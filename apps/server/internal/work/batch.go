package work

import (
	"fmt"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// The same change in many places. Below batchFrom files one builder does all.
// These numbers are worked out, not measured.
const (
	batchFrom   = 50
	trialFiles  = 5
	groupFiles  = 25
	sameReason  = 3
	sampleFiles = 10
	// groupTries is how often a group is tried before a person is asked.
	groupTries = 2
)

// placeList is the list of places of a ticket, and the tasks that work through it.
type placeList struct {
	Places  []contracts.BatchPlaces `json:"places"`
	TaskIDs []string                `json:"taskIds"`
}

func batchKey(runID string) string  { return "batch/" + runID }
func trialKey(commit string) string { return "trial-checked/" + commit }

// batchOf finds the list that the latest plan of a ticket made, and its tasks.
// Without one it is nil.
func (s *step) batchOf(ticketID string) (*placeList, []contracts.Task, error) {
	runs, err := runsOf(s, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return nil, nil, err
	}
	run, ok := latestRun(runs, contracts.StageKeyPlan)
	if !ok {
		return nil, nil, nil
	}
	var b placeList
	if err := s.kept(batchKey(run.Id), &b); err != nil || len(b.Places) == 0 {
		return nil, nil, err
	}
	all, err := s.tasksOf(ticketID)
	if err != nil {
		return nil, nil, err
	}
	tasks := slices.DeleteFunc(all, func(t contracts.Task) bool { return !slices.Contains(b.TaskIDs, t.Id) })
	for i := range b.Places {
		p := &b.Places[i]
		for _, t := range tasks {
			if t.RepositoryId != p.RepositoryId {
				continue
			}
			if t.LeftOut != nil {
				p.LeftOut = append(p.LeftOut, *t.LeftOut...)
			}
			if t.State != contracts.TaskStateStopped {
				continue
			}
			for _, file := range t.Files {
				if slices.Contains(p.Files, file) {
					p.LeftOut = append(p.LeftOut, contracts.LeftOut{File: file, Reason: "A person skipped this group."})
				}
			}
		}
	}
	return &b, tasks, nil
}

func isGrouped(t contracts.Task) bool { return t.Group != nil }

func isGroup(t contracts.Task, kind contracts.TaskGroup) bool {
	return t.Group != nil && *t.Group == kind
}

// placesOf checks the places that code found for a plan.
func placesOf(cmd contracts.HandInCommand, ticket contracts.Ticket, names map[string]string) (places []contracts.BatchPlaces, found []string) {
	seen := map[string]bool{}
	for _, one := range *cmd.Batch {
		name, known := names[one.RepositoryId]
		switch {
		case !known:
			found = append(found, "A search is about a repository that is not part of the ticket.")
			continue
		case seen[one.RepositoryId]:
			found = append(found, "“"+name+"” has two searches. Make them one.")
			continue
		}
		seen[one.RepositoryId] = true
		files := []string{}
		if cmd.Places != nil {
			for _, f := range *cmd.Places {
				if f.RepositoryId == one.RepositoryId {
					files = append(files, f.Files...)
				}
			}
		}
		slices.Sort(files)
		files = slices.DeleteFunc(slices.Compact(files), func(file string) bool { return slices.Contains(one.Shared, file) })
		if slices.ContainsFunc(append(slices.Clone(files), one.Shared...), func(file string) bool { return !cleanPath(file) }) {
			found = append(found, "A file of “"+name+"” has no name that can be used.")
		}
		if len(files) == 0 {
			found = append(found, "The search finds no place in “"+name+"”.")
		}
		places = append(places, contracts.BatchPlaces{
			RepositoryId: one.RepositoryId, Search: one.Search, Files: files, Shared: append([]string{}, one.Shared...), LeftOut: []contracts.LeftOut{},
		})
	}
	for _, r := range ticket.Repositories {
		if !seen[r.RepositoryId] {
			found = append(found, "No search is about “"+names[r.RepositoryId]+"”, which belongs to this ticket.")
		}
	}
	return places, found
}

// spread picks files that lie evenly over a list.
func spread(files []string, most int) []string {
	if len(files) <= most {
		return slices.Clone(files)
	}
	picked := make([]string, most)
	for i := range picked {
		picked[i] = files[i*len(files)/most]
	}
	return picked
}

// groupsOf splits the places. Groups share no file and never mix repositories.
func groupsOf(places []contracts.BatchPlaces, part map[string]contracts.PartName) (tasks []contracts.HandedTask, kinds []contracts.TaskGroup) {
	total, most := 0, 0
	for i, p := range places {
		total += len(p.Files)
		if len(p.Files) > len(places[most].Files) {
			most = i
		}
	}
	add := func(kind contracts.TaskGroup, title, repository string, files, after []string) string {
		key := fmt.Sprintf("%d", len(tasks)+1)
		tasks = append(tasks, contracts.HandedTask{
			Key: key, Title: &title, Part: part[repository], RepositoryId: repository, Files: files, DependsOn: append([]string{}, after...),
		})
		kinds = append(kinds, kind)
		return key
	}
	if total < batchFrom {
		for _, p := range places {
			add("", "Change all places", p.RepositoryId, append(slices.Clone(p.Files), p.Shared...), nil)
		}
		return tasks, kinds
	}
	example := spread(places[most].Files, trialFiles)
	trial := add(contracts.TaskGroupTrial, fmt.Sprintf("Trial with %d files", len(example)), places[most].RepositoryId, example, nil)
	var all []string
	number := 0
	for i, p := range places {
		left := slices.Clone(p.Files)
		if i == most {
			left = slices.DeleteFunc(left, func(file string) bool { return slices.Contains(example, file) })
		}
		for files := range slices.Chunk(left, groupFiles) {
			number++
			all = append(all, add(contracts.TaskGroupGroup, fmt.Sprintf("Group %d", number), p.RepositoryId, slices.Clone(files), []string{trial}))
		}
	}
	for _, p := range places {
		if len(p.Shared) > 0 {
			add(contracts.TaskGroupShared, "Files that all places need", p.RepositoryId, p.Shared, append([]string{trial}, all...))
		}
	}
	return tasks, kinds
}

// takeBatch makes the tasks of a plan that names places in the place of tasks.
func (s *step) takeBatch(it item, r report) ([]string, error) {
	names, part := map[string]string{}, map[string]contracts.PartName{}
	for _, one := range it.ticket.Repositories {
		repository, err := store.Get[contracts.Repository](s, one.RepositoryId)
		if err != nil {
			return nil, err
		}
		names[repository.Id] = repository.Name
	}
	for _, one := range *r.Batch {
		if _, err := contracts.NewTaskNumber("AB", 1, one.Part, 1); err != nil {
			return []string{err.Error()}, nil
		}
		part[one.RepositoryId] = one.Part
	}
	places, found := placesOf(r.HandInCommand, *it.ticket, names)
	if len(found) > 0 {
		return found, nil
	}
	handed, kinds := groupsOf(places, part)
	made, err := s.makeTasks(it, handed, kinds)
	if err != nil {
		return nil, err
	}
	b := placeList{Places: places}
	for _, t := range made {
		b.TaskIDs = append(b.TaskIDs, t.Id)
	}
	return nil, s.keep(batchKey(r.job.StageRunId), b)
}

// isRepair says whether a build was begun to repair something, or to do what a
// person asked for, when all groups are done.
func (s *step) isRepair(it item, run contracts.StageRun) (bool, error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return false, err
	}
	i := slices.IndexFunc(runs, func(r contracts.StageRun) bool { return r.Stage == run.Stage && r.Attempt == run.Attempt-1 })
	if i < 0 {
		return false, nil
	}
	why := text(runs[i].Reason)
	return why == changedSince || why == tryAgain || strings.HasPrefix(why, rework) || strings.HasPrefix(why, sentBack), nil
}

// triedBefore are the results of a group in a run that did not pass its check.
func (s *step) triedBefore(job contracts.Job) (contracts.Task, []report, error) {
	var task contracts.Task
	if job.TaskId == nil {
		return task, nil, nil
	}
	task, err := store.Get[contracts.Task](s, *job.TaskId)
	if err != nil || !isGrouped(task) {
		return task, nil, err
	}
	jobs, err := jobsOf(s, job.StageRunId)
	if err != nil {
		return task, nil, err
	}
	before, err := s.reports(slices.DeleteFunc(jobs, func(j contracts.Job) bool {
		return j.TaskId == nil || *j.TaskId != task.Id || j.Id == job.Id
	}))
	return task, before, err
}

// batchBuild takes a batch as far as it goes: the trial and its check, the
// groups, the files that all need, and a look at the whole. It says whether
// nothing is missing.
func (s *step) batchBuild(it item, run contracts.StageRun, tasks []contracts.Task) (bool, error) {
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return false, err
	}
	open := 0
	running, handed := map[string]bool{}, map[string]int{}
	for _, job := range jobs {
		if job.End == nil {
			open++
		}
		if job.TaskId == nil {
			continue
		}
		switch {
		case job.End == nil:
			running[*job.TaskId] = true
		case *job.End == contracts.JobEndHandedIn && !job.OutOfDate:
			handed[*job.TaskId]++
		}
	}
	missing := slices.DeleteFunc(slices.Clone(tasks), func(t contracts.Task) bool {
		return t.State == contracts.TaskStateDone || t.State == contracts.TaskStateStopped
	})

	if checked, err := s.trialChecked(it, run, tasks, jobs); err != nil || !checked {
		return false, err
	}
	failed := slices.DeleteFunc(slices.Clone(missing), func(t contracts.Task) bool { return running[t.Id] || handed[t.Id] < groupTries })
	if len(failed) > 0 {
		if stopped, err := s.stopBatch(it, jobs, failed, open == 0 && len(failed) == len(missing)); err != nil || stopped {
			return false, err
		}
	}
	waits := func(id string) bool {
		return slices.ContainsFunc(missing, func(t contracts.Task) bool { return t.Id == id })
	}
	for _, t := range missing {
		if open >= max(sideBySide, run.Strategy.CopiesAtOnce) || running[t.Id] || handed[t.Id] >= groupTries || slices.ContainsFunc(t.DependsOnIds, waits) {
			continue
		}
		if err := s.newJob(it, run, contracts.Job{TaskId: &t.Id, RepositoryId: &t.RepositoryId}); err != nil {
			return false, err
		}
		open++
	}
	if open > 0 {
		return false, nil
	}
	if len(missing) > 0 {
		// Only what waits for a failed group is left.
		_, err := s.stopBatch(it, jobs, failed, true)
		return false, err
	}
	return s.lookAtAll(it, run, jobs)
}

// trialChecked lets a second reader look at the trial before it is the example
// for all others.
func (s *step) trialChecked(it item, run contracts.StageRun, tasks []contracts.Task, jobs []contracts.Job) (bool, error) {
	i := slices.IndexFunc(tasks, func(t contracts.Task) bool { return isGroup(t, contracts.TaskGroupTrial) })
	if i < 0 || tasks[i].State != contracts.TaskStateDone {
		return true, nil
	}
	trial, checked := tasks[i], false
	made, err := s.example(it, trial)
	if err != nil || made == nil {
		return false, err
	}
	key := trialKey(made.RepositoryId + "/" + made.Commit)
	if err := s.kept(key, &checked); err != nil || checked {
		return checked, err
	}
	readers := slices.DeleteFunc(slices.Clone(jobs), func(j contracts.Job) bool { return j.Copy == nil || *j.Copy != copyReader })
	if len(readers) == 0 {
		reader := copyReader
		return false, s.newJob(it, run, contracts.Job{Copy: &reader})
	}
	if done, _ := jobsDone(readers); !done {
		return false, nil
	}
	reports, err := s.reports(readers)
	if err != nil {
		return false, err
	}
	if found := failures(reports); len(found) > 0 {
		if err := s.setTask(trial.Id, contracts.TaskStateWorking); err != nil {
			return false, err
		}
		return false, s.retryAs(trialWas, it, run.Stage, found)
	}
	return true, s.keep(key, true)
}

// trialAgain makes the trial again with what the groups ran into. Work never goes
// back behind its plan, so the example says what the plan did not.
func (s *step) trialAgain(it item, card contracts.Decision) error {
	_, tasks, err := s.batchOf(it.id())
	if err != nil {
		return err
	}
	for _, t := range tasks {
		if isGroup(t, contracts.TaskGroupTrial) {
			if err := s.setTask(t.Id, contracts.TaskStateWorking); err != nil {
				return err
			}
		}
	}
	return s.sendBackStages(it, sentBack+strings.Join(append([]string{ruleText.reason}, card.Facts...), "\n"), contracts.StageKeyBuild)
}

// stopBatch asks a person when groups failed twice: at once when several did for
// the same reason, because then the rule is wrong, and else when nothing else is
// left to do.
func (s *step) stopBatch(it item, jobs []contracts.Job, failed []contracts.Task, last bool) (bool, error) {
	times, facts := map[string]int{}, []string{}
	most := ""
	for _, t := range failed {
		own := slices.DeleteFunc(slices.Clone(jobs), func(j contracts.Job) bool { return j.TaskId == nil || *j.TaskId != t.Id })
		reports, err := s.reports(own)
		if err != nil {
			return false, err
		}
		if len(reports) == 0 {
			continue
		}
		found := failures(reports[len(reports)-1:])
		for i, f := range found {
			if !slices.ContainsFunc(found[:i], func(before contracts.Failure) bool { return before.Check == f.Check }) {
				times[f.Check]++
			}
			if times[f.Check] > times[most] {
				most = f.Check
			}
		}
		if len(found) > 0 && len(facts) < 10 {
			facts = append(facts, text(t.Title)+": "+lineOf(found[0]))
		}
	}
	switch {
	case times[most] >= sameReason:
		return true, s.stuck(it, ruleText, stuckOptions, facts, nil)
	case last:
		return true, s.stuck(it, groupsText, stuckOptions, facts, nil)
	}
	return false, nil
}

// aboutRule says whether a card asks about a batch whose rule is wrong.
func aboutRule(card contracts.Decision) bool {
	return card.Kind == contracts.DecisionKindStuck && card.JobId == nil && card.Question == ruleText.question
}

// lookAtAll lets one builder repair what came back, and then code runs all tests
// and compares every repository with the list.
func (s *step) lookAtAll(it item, run contracts.StageRun, jobs []contracts.Job) (bool, error) {
	has := func(what func(contracts.Job) bool) bool { return slices.ContainsFunc(jobs, what) }
	byTask := has(func(j contracts.Job) bool { return j.TaskId != nil })
	repaired := has(func(j contracts.Job) bool { return j.TaskId == nil && j.RepositoryId != nil && !withoutAgent(j) })
	if !byTask && !repaired {
		if repair, err := s.isRepair(it, run); err != nil || repair {
			if err == nil {
				err = s.repositoryJobs(it, run)
			}
			return false, err
		}
	}
	complete, yes := true, true
	for _, r := range it.ticket.Repositories {
		if has(func(j contracts.Job) bool { return isTrue(j.TestsOnly) && text(j.RepositoryId) == r.RepositoryId }) {
			continue
		}
		complete = false
		if err := s.newJob(it, run, contracts.Job{RepositoryId: &r.RepositoryId, TestsOnly: &yes}); err != nil {
			return false, err
		}
	}
	return complete, nil
}

// lastOfEach leaves out what a group handed in before it was tried again.
func lastOfEach(reports []report) []report {
	var all []report
	for i, r := range reports {
		if r.job.TaskId == nil || !slices.ContainsFunc(reports[i+1:], func(later report) bool {
			return later.job.TaskId != nil && *later.job.TaskId == *r.job.TaskId
		}) {
			all = append(all, r)
		}
	}
	return all
}

// keepLeftOut notes which places stay as they are. The runner hands in all of
// them for the files that the job was about.
func (s *step) keepLeftOut(it item, job contracts.Job, cmd contracts.HandInCommand) error {
	if cmd.LeftOut == nil || job.RepositoryId == nil {
		return nil
	}
	b, tasks, err := s.batchOf(it.id())
	if err != nil || b == nil {
		return err
	}
	tasks = slices.DeleteFunc(tasks, func(t contracts.Task) bool {
		return t.RepositoryId != *job.RepositoryId || job.TaskId != nil && t.Id != *job.TaskId || t.State == contracts.TaskStateStopped
	})
	for i, t := range tasks {
		left := []contracts.LeftOut{}
		for _, one := range *cmd.LeftOut {
			known := slices.ContainsFunc(tasks, func(o contracts.Task) bool { return slices.Contains(o.Files, one.File) })
			// What main brought in since the plan stands with the first task.
			if slices.Contains(t.Files, one.File) || !known && i == 0 {
				one.Reason = cover(one.Reason)
				left = append(left, one)
			}
		}
		if len(left) == 0 && t.LeftOut == nil {
			continue
		}
		t.LeftOut = &left
		if err := s.save(&t); err != nil {
			return err
		}
	}
	return nil
}

// batchMaterial says what a job does of a batch.
func (s *step) batchMaterial(m *contracts.JobMaterial, it item, run contracts.StageRun, job contracts.Job) error {
	if run.Stage != contracts.StageKeyBuild && run.Stage != contracts.StageKeyReview {
		return nil
	}
	b, tasks, err := s.batchOf(it.id())
	if err != nil || b == nil {
		return err
	}
	work := contracts.BatchWork{Places: b.Places}
	if job.RepositoryId != nil {
		work.Places = slices.DeleteFunc(slices.Clone(b.Places), func(p contracts.BatchPlaces) bool { return p.RepositoryId != *job.RepositoryId })
	}
	trial := slices.IndexFunc(tasks, func(t contracts.Task) bool { return isGroup(t, contracts.TaskGroupTrial) })
	// only is the task that the job is about, and nothing else.
	var only *contracts.Task
	switch {
	case m.Task != nil && isGrouped(*m.Task):
		only = m.Task
	case run.Stage == contracts.StageKeyBuild && job.Copy != nil && *job.Copy == copyReader && trial >= 0:
		only = &tasks[trial]
	}
	if only != nil {
		work.Group, work.Files = only.Group, &only.Files
		work.Places = slices.DeleteFunc(slices.Clone(work.Places), func(p contracts.BatchPlaces) bool { return p.RepositoryId != only.RepositoryId })
		for i := range work.Places {
			p := &work.Places[i]
			inside := func(file string) bool { return slices.Contains(only.Files, file) }
			p.Files = slices.DeleteFunc(slices.Clone(p.Files), func(file string) bool { return !inside(file) })
			p.LeftOut = slices.DeleteFunc(slices.Clone(p.LeftOut), func(l contracts.LeftOut) bool { return !inside(l.File) })
		}
	}
	if trial >= 0 && only != nil && only.Id != tasks[trial].Id {
		if work.Example, err = s.example(it, tasks[trial]); err != nil {
			return err
		}
	}
	if run.Stage == contracts.StageKeyReview {
		sample := []contracts.FoundPlaces{}
		for _, p := range b.Places {
			sample = append(sample, contracts.FoundPlaces{RepositoryId: p.RepositoryId, Files: spread(p.Files, sampleFiles)})
		}
		work.Sample = &sample
	}
	m.Batch = &work
	return nil
}

// example is where the trial began, and what it handed in last.
func (s *step) example(it item, trial contracts.Task) (*contracts.WrittenTests, error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	var found *contracts.WrittenTests
	for _, run := range runs {
		if run.Stage != contracts.StageKeyBuild {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		for _, job := range jobs {
			if job.TaskId == nil || *job.TaskId != trial.Id || job.ResultCommit == nil {
				continue
			}
			for _, start := range job.StartCommits {
				if start.RepositoryId == trial.RepositoryId {
					found = &contracts.WrittenTests{RepositoryId: trial.RepositoryId, Start: start.Commit, Commit: *job.ResultCommit}
				}
			}
		}
	}
	return found, nil
}

// scriptsOf are the scripts that made an exact change until now, the last one of
// each repository.
func (s *step) scriptsOf(it item, run contracts.StageRun, job contracts.Job) ([]contracts.ScriptOf, error) {
	if it.ticket.Path == nil || *it.ticket.Path != contracts.TicketPathExact ||
		run.Stage != contracts.StageKeyBuild && run.Stage != contracts.StageKeyReview {
		return nil, nil
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	all := []contracts.ScriptOf{}
	for _, one := range runs {
		if one.Stage != contracts.StageKeyBuild {
			continue
		}
		jobs, err := jobsOf(s, one.Id)
		if err != nil {
			return nil, err
		}
		reports, err := s.reports(jobs)
		if err != nil {
			return nil, err
		}
		for _, r := range reports {
			id := text(r.job.RepositoryId)
			if id == "" || job.RepositoryId != nil && *job.RepositoryId != id {
				continue
			}
			i := slices.IndexFunc(all, func(o contracts.ScriptOf) bool { return o.RepositoryId == id })
			if i < 0 {
				if r.Script == nil {
					continue
				}
				i = len(all)
				all = append(all, contracts.ScriptOf{RepositoryId: id, LeftOut: []contracts.LeftOut{}})
			}
			if r.Script != nil {
				all[i].Script = *r.Script
				all[i].Script.Text = cover(r.Script.Text)
			}
			if r.LeftOut != nil {
				all[i].LeftOut = *r.LeftOut
			}
		}
	}
	return all, nil
}

// triesOf counts the tries of a job. How often the trial was made again says
// nothing about the groups or the review, so each counts its own.
func triesOf(runs []contracts.StageRun, stage contracts.StageKey, task contracts.Task, before int) int {
	switch {
	case isGroup(task, contracts.TaskGroupTrial):
		return triesUsed(runs, stage, trialWas) + before
	case isGrouped(task):
		return before
	}
	return triesUsed(runs, stage, rework) + before
}
