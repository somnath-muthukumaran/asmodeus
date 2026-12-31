package work

import (
	"cmp"
	"regexp"
	"slices"
	"strconv"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// writesCode are the stages whose jobs change the code of a ticket. A merge only
// brings it into main.
var writesCode = []contracts.StageKey{contracts.StageKeyTests, contracts.StageKeyBuild}

// Changes is what a ticket has changed, without the lines.
func (s *Service) Changes(who access.Asker, ticketID string) (contracts.TicketChanges, error) {
	changes := contracts.TicketChanges{
		State: contracts.TicketChangesStateNone, Jobs: []contracts.ChangesOfJob{},
		Findings: []contracts.ReviewFinding{}, Protected: []contracts.ProtectedChange{},
		Comments: []contracts.Remark{}, RuleChanges: []contracts.ProposedRuleChange{},
		NewPackages: []contracts.NewPackage{}, NotChecked: []string{},
	}
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	it, err := load(st, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return changes, err
	}
	runs, err := runsOf(st, it.kind, ticketID)
	if err != nil {
		return changes, err
	}
	for _, stage := range writesCode {
		jobs, err := st.changesOfStage(who, it, runs, stage)
		if err != nil {
			return changes, err
		}
		changes.Jobs = append(changes.Jobs, jobs...)
	}
	if err := st.protectedChanges(&changes, it); err != nil {
		return changes, err
	}
	if err := st.reviewOf(&changes, it, runs); err != nil {
		return changes, err
	}
	if err := st.said(&changes, who, it, runs); err != nil {
		return changes, err
	}
	if changes.Asked, err = st.askedLast(it); err != nil {
		return changes, err
	}
	return changes, st.stateOfChanges(&changes, it, runs)
}

// changesOfStage has one entry for each task or repository that saved code, that
// of the latest job that did. What an earlier round saved is shown until the next
// one saves. Each has only the files that it changed itself in one of its rounds.
func (s *step) changesOfStage(who access.Asker, it item, runs []contracts.StageRun, stage contracts.StageKey) ([]contracts.ChangesOfJob, error) {
	runs = slices.DeleteFunc(slices.Clone(runs), func(r contracts.StageRun) bool { return r.Stage != stage })
	slices.SortStableFunc(runs, func(a, b contracts.StageRun) int { return a.Attempt - b.Attempt })
	runOf := map[string]contracts.StageRun{}
	var jobs []contracts.Job
	for _, run := range runs {
		some, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		for _, job := range some {
			runOf[job.Id] = run
		}
		jobs = append(jobs, some...)
	}
	var all []contracts.ChangesOfJob
	at := map[string]int{}
	own := []map[string]bool{}
	for _, job := range jobs {
		if job.RepositoryId == nil {
			continue
		}
		kept, err := checkpointsOf(s, job.Id)
		if err != nil {
			return nil, err
		}
		if len(kept) == 0 {
			continue
		}
		row, _, err := s.rowOf(who, job, runOf[job.Id], nil)
		if err != nil {
			return nil, err
		}
		one := contracts.ChangesOfJob{
			JobId: job.Id, RepositoryId: *job.RepositoryId, TaskId: job.TaskId, TaskNumber: row.TaskNumber, Part: row.Part,
			State: row.State, Done: []string{}, Checkpoints: shownCheckpoints(kept),
		}
		reports, err := s.reports([]contracts.Job{job})
		if err != nil {
			return nil, err
		}
		for _, r := range reports {
			for _, done := range r.Handover.Done {
				one.Done = append(one.Done, cover(done))
			}
		}
		if job.End == nil && job.Computer != nil && job.LeaseUntil != nil && !job.LeaseUntil.After(s.Now()) {
			paused, err := s.jobPaused(job, it)
			if err != nil {
				return nil, err
			}
			if !paused {
				gone := true
				one.NotReachable = &gone
			}
		}
		key := text(job.TaskId)
		if key == "" {
			key = *job.RepositoryId + "/" + text(job.Copy)
		}
		i, again := at[key]
		if again {
			all[i] = one
		} else {
			i = len(all)
			at[key], all, own = i, append(all, one), append(own, map[string]bool{})
		}
		for _, name := range kept[len(kept)-1].Own {
			own[i][name] = true
		}
	}
	for i, one := range all {
		for j, c := range one.Checkpoints {
			one.Checkpoints[j].Files = slices.DeleteFunc(c.Files, func(f contracts.ChangedFile) bool { return !own[i][f.Path] })
		}
	}
	return all, nil
}

// lastFiles are the files of an entry as of its last checkpoint.
func lastFiles(one contracts.ChangesOfJob) []contracts.ChangedFile {
	return one.Checkpoints[len(one.Checkpoints)-1].Files
}

// protectedChanges names the changed files that not everybody may approve.
func (s *step) protectedChanges(changes *contracts.TicketChanges, it item) error {
	if len(changes.Jobs) == 0 {
		return nil
	}
	rule, err := s.ruleFor(it.ticket.AppId, contracts.DecisionKindFile)
	if err != nil {
		return err
	}
	seen := map[[2]string]bool{}
	for _, one := range changes.Jobs {
		repository, err := store.Get[contracts.Repository](s, one.RepositoryId)
		if err != nil {
			return err
		}
		patterns, err := s.protectedPatterns(repository)
		if err != nil {
			return err
		}
		is := protects(slices.Concat(ruleFiles, patterns))
		for _, file := range lastFiles(one) {
			key := [2]string{one.RepositoryId, file.Path}
			if !seen[key] && is(file.Path) {
				seen[key] = true
				changes.Protected = append(changes.Protected, contracts.ProtectedChange{
					RepositoryId: one.RepositoryId, Path: file.Path, MayApprove: rule.Roles,
				})
			}
		}
	}
	return nil
}

var placeLine = regexp.MustCompile(`^\s*(.*?)(?:(?::|,? line )(\d+)(?:[:-]\d+)*)?\s*$`)

// reviewOf adds what the latest review that has a result says.
func (s *step) reviewOf(changes *contracts.TicketChanges, it item, runs []contracts.StageRun) error {
	run, reports, err := s.latestReview(runs)
	if err != nil || len(reports) == 0 {
		return err
	}
	changed := map[string]bool{}
	for _, one := range changes.Jobs {
		for _, file := range lastFiles(one) {
			changed[file.Path] = true
		}
	}
	var reviewed []contracts.RepositoryCommit
	if err := s.kept(reviewedKey(run.Id), &reviewed); err != nil {
		return err
	}
	lines := []string{}
	at := reports[0].job.UpdatedAt
	for _, r := range reports {
		if r.job.UpdatedAt.After(at) {
			at = r.job.UpdatedAt
		}
		for _, done := range r.Handover.Done {
			lines = append(lines, cover(done))
		}
		if r.Findings == nil {
			continue
		}
		for i, f := range *r.Findings {
			f.Text = cover(f.Text)
			if f.HowToSee != nil {
				how := cover(*f.HowToSee)
				f.HowToSee = &how
			}
			one := contracts.ReviewFinding{Id: findingID(r.job.Id, i), Finding: f}
			if parts := placeLine.FindStringSubmatch(text(f.Place)); parts != nil && changed[parts[1]] {
				one.Path = &parts[1]
				if line, err := strconv.Atoi(parts[2]); err == nil && line > 0 {
					one.Line = &line
				}
			}
			changes.Findings = append(changes.Findings, one)
		}
	}
	changes.Summary = &struct {
		At        time.Time `json:"at"`
		Lines     []string  `json:"lines"`
		OutOfDate bool      `json:"outOfDate"`
	}{at, lines, reviewed != nil && !sameCommits(reviewed, commitsOf(*it.ticket))}
	return nil
}

// stateOfChanges says where the code stands, and which card asks about it.
func (s *step) stateOfChanges(changes *contracts.TicketChanges, it item, runs []contracts.StageRun) error {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	open := map[contracts.DecisionKind]*string{}
	var accept *contracts.Decision
	for i, card := range cards {
		// Two agents that disagree are no conflict of the code.
		if isOpen(card) && !disagrees(card) {
			open[card.Kind] = &cards[i].Id
		}
		if card.Kind == contracts.DecisionKindAccept && card.State != contracts.DecisionStateVoid {
			accept = &cards[i]
		}
	}
	for _, kind := range []contracts.DecisionKind{contracts.DecisionKindConflict, contracts.DecisionKindAccept, contracts.DecisionKindFile} {
		if changes.DecisionId = open[kind]; changes.DecisionId != nil {
			break
		}
	}
	working := false
	for _, run := range runs {
		if run.Stage == contracts.StageKeyRelease || ended(run) {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return err
		}
		working = working || slices.ContainsFunc(jobs, func(j contracts.Job) bool { return j.End == nil })
	}
	yes := accept != nil && accept.State == contracts.DecisionStateDone && sameCommits(accept.Commits, commitsOf(*it.ticket))
	switch {
	case open[contracts.DecisionKindConflict] != nil:
		changes.State = contracts.TicketChangesStateConflict
	case open[contracts.DecisionKindAccept] != nil:
		changes.State = contracts.TicketChangesStateReady
	case yes || merged(*it.ticket):
		changes.State = contracts.TicketChangesStateAccepted
	case accept != nil && accept.State == contracts.DecisionStateSentBack:
		changes.State = contracts.TicketChangesStateChangesAsked
	case working || len(changes.Jobs) > 0:
		changes.State = contracts.TicketChangesStateWriting
	}
	return nil
}

// ChangedFile is the lines of one file at a checkpoint of this ticket. With
// since, only what changed after the checkpoint before it.
func (s *Service) ChangedFile(ticketID, id, name, since string) (contracts.FileChange, error) {
	var found contracts.FileChange
	missing := refuse(contracts.ErrorCodeNotFound, "This does not exist.")
	jobID, number, ok := parseCheckpoint(id)
	if !ok {
		return found, missing
	}
	r := s.Store
	job, err := store.Get[contracts.Job](r, jobID)
	if err != nil {
		return found, err
	}
	run, err := store.Get[contracts.StageRun](r, job.StageRunId)
	if err != nil {
		return found, err
	}
	if run.ItemKind != contracts.ItemKindTicket || run.ItemId != ticketID {
		return found, missing
	}
	one, ok, err := keptAs[checkpoint](r, checkpointsKey(jobID), number)
	if err != nil || !ok {
		return found, cmp.Or(err, missing)
	}
	i := slices.IndexFunc(one.Files, func(f contracts.ChangedFile) bool { return f.Path == name })
	if i < 0 {
		return found, missing
	}
	if since != "" {
		sinceJob, before, ok := parseCheckpoint(since)
		if !ok || sinceJob != jobID {
			return found, missing
		}
		if body, err := r.Report(checkpointsKey(jobID), before); err != nil || body == nil {
			return found, cmp.Or(err, missing)
		}
		if before != number-1 {
			return found, invalid("Only what changed since the checkpoint just before can be shown.")
		}
	}
	lines, _, err := keptAs[patch](r, patchKey(jobID, number), fileNumber(i))
	found.File, found.Patch = one.Files[i], lines.Patch
	if since != "" {
		found.Patch = lines.SinceLast
	}
	return found, err
}

// said adds what people said about the code, what they can do now, and what is
// worth seeing apart: proposed rules, new packages, and what nobody checked.
func (s *step) said(changes *contracts.TicketChanges, who access.Asker, it item, runs []contracts.StageRun) error {
	remarks, _, err := remarksOf(s, it.id())
	if err != nil {
		return err
	}
	for _, one := range remarks {
		if one.Kind == contracts.RemarkKindComment {
			changes.Comments = append(changes.Comments, one.Remark)
		}
		for i, f := range changes.Findings {
			if f.Id == text(one.FindingId) {
				changes.Findings[i].Remark = &one.Remark
			}
		}
	}
	changes.MayRemark = mayRemark(*it.ticket) == nil && len(changes.Jobs) > 0 && who.Change(contracts.ObjectKindTicket, it.id()) == nil
	if changes.RuleChanges, err = s.ruleChanges(it, runs); err != nil {
		return err
	}
	if len(changes.RuleChanges) > 0 {
		_, refused := s.mayAcceptRules(*it.ticket)
		changes.MayChangeRules = refused == nil
	}
	if err := s.packagesOf(changes); err != nil {
		return err
	}
	if len(runs) > 0 {
		w, err := s.ticketWork(it.id())
		if err != nil {
			return err
		}
		if !w.stageOn(contracts.StageKeyReview) {
			changes.NotChecked = append(changes.NotChecked, "Nobody reviewed the code.")
		}
		if !w.stageOn(contracts.StageKeyTesting) {
			changes.NotChecked = append(changes.NotChecked, "No agent used the result. You are the first.")
		}
		if w.rules.Tests == contracts.TestScopeNone {
			changes.NotChecked = append(changes.NotChecked, "No new tests were asked for.")
		}
		names, err := s.notReal(it)
		if err != nil {
			return err
		}
		for _, name := range names {
			changes.NotChecked = append(changes.NotChecked, "The tests ran without the real "+name+". It could not run there, so its description answered.")
		}
	}
	return nil
}

// notReal names the services that were not real when the build was tested.
func (s *step) notReal(it item) ([]string, error) {
	reports, err := s.buildReports(it.id())
	if err != nil {
		return nil, err
	}
	var ids []string
	for _, r := range reports {
		if r.TestRuns == nil {
			continue
		}
		for _, run := range *r.TestRuns {
			if run.StandIns != nil {
				ids = append(ids, *run.StandIns...)
			}
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	repositories, err := s.repositoriesOf(it.ticket.AppId)
	return namesOf(repositories, ids), err
}

// packagesOf names the packages that the ticket adds.
func (s *step) packagesOf(changes *contracts.TicketChanges) error {
	for _, one := range changes.Jobs {
		last := one.Checkpoints[len(one.Checkpoints)-1]
		whole, found, err := keptAs[checkpoint](s, checkpointsKey(one.JobId), last.Number)
		if err != nil {
			return err
		}
		if !found {
			continue
		}
		for i, file := range whole.Files {
			if packageLines(file.Path) == nil || !slices.ContainsFunc(last.Files, func(f contracts.ChangedFile) bool { return f.Path == file.Path }) {
				continue
			}
			lines, _, err := keptAs[patch](s, patchKey(one.JobId, last.Number), fileNumber(i))
			if err != nil {
				return err
			}
			for _, name := range newPackages(file.Path, text(lines.Patch)) {
				added := contracts.NewPackage{RepositoryId: one.RepositoryId, Path: file.Path, Name: name}
				if !slices.Contains(changes.NewPackages, added) {
					changes.NewPackages = append(changes.NewPackages, added)
				}
			}
		}
	}
	return nil
}
