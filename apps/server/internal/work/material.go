package work

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// running is a job of a runner that has its token. The instructions of an agent
// and what is kept about a delivery are for nobody else.
func (s *step) running(jobID string, number int, token string) (contracts.Job, error) {
	job, delivery, err := s.delivery(jobID, number, token)
	if err != nil {
		return job, err
	}
	if number == 0 {
		delivery.Number = job.Delivery
	}
	effect, err := contracts.CheckRenew(job, delivery, job.Versions, versions)
	if err == nil && effect != contracts.EffectDone {
		err = refuse(contracts.ErrorCodeWrongStep, "This job has ended.")
	}
	return job, err
}

// Material is all that the runner makes the briefing of a job from.
func (s *Service) Material(ctx context.Context, person contracts.Person, jobID, token string,
	here contracts.ToolsHere) (material contracts.JobMaterial, err error) {
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		job, err := st.running(jobID, 0, token)
		if err != nil {
			return err
		}
		if err := st.keepTools(here.Tools); err != nil {
			return err
		}
		material, err = st.material(job, here)
		return err
	})
	return material, err
}

func (s *step) material(job contracts.Job, here contracts.ToolsHere) (contracts.JobMaterial, error) {
	m := contracts.JobMaterial{
		Mode: contracts.AgentModeAskFirst, Checks: []contracts.Check{}, Documents: []contracts.Document{},
		StagesOff: []contracts.StageKey{}, Agreements: []contracts.Agreement{}, Repositories: []contracts.Repository{},
		Answers: []contracts.AnsweredQuestion{}, Wishes: []contracts.AnsweredWish{},
		Knowledge: []contracts.KnowledgeExtract{}, Outside: []contracts.OutsideText{},
	}
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil {
		return m, err
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return m, err
	}
	appID, err := it.appID(s)
	if err != nil {
		return m, err
	}
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return m, err
	}
	if job.TaskId != nil {
		task, err := store.Get[contracts.Task](s, *job.TaskId)
		if err != nil {
			return m, err
		}
		m.Task = &task
	}
	m.Ticket, m.Idea, m.Knowledge = it.ticket, it.idea, mapExtract(app)
	if it.ticket != nil && it.ticket.IdeaId != nil {
		idea, err := store.Get[contracts.Idea](s, *it.ticket.IdeaId)
		if err != nil {
			return m, err
		}
		m.Idea = &idea
	}
	// One page is written again as a whole, so that it stays one page.
	if job.Copy == nil && run.Draft != nil && run.Draft.Text != "" && run.Stage != contracts.StageKeyDiscovery {
		m.Draft = &run.Draft.Text
	}
	m.Recipe = app.RunRecipe
	if it.ticket != nil && isBase(app, it.ticket.Id) {
		yes := true
		m.Base = &yes
	}
	if !isTrue(job.SettledOnly) {
		if m.Merge, err = s.mergeWork(it, run, job); err != nil {
			return m, err
		}
	}
	// A merge, running the tests and accepted rules are code. They need no tool, and never wait
	// for one.
	code := m.Merge != nil || withoutAgent(job)
	if code {
		here.Tools = nil
	}
	m.TestsOnly = job.TestsOnly
	if err := s.setup(&m, &job, run, app, here); err != nil {
		return m, err
	}
	if code {
		m.Waits, m.Instructions = nil, ""
	}
	if it.ticket != nil {
		if m.Checks, _, err = s.checksOf(*it.ticket); err != nil {
			return m, err
		}
	}
	if !code {
		if err := s.withPages(&m, &job, app, len(here.Tools) > 0); err != nil {
			return m, err
		}
	}
	// The versions that the run started with. A job whose document changed since
	// is held when it hands in. A second reader also gets what was just written.
	reads := run.Reads
	if job.Copy != nil && *job.Copy == copyReader {
		reads = withWritten(run)
	}
	for _, ref := range reads {
		document, err := store.Get[contracts.Document](s, ref.DocumentId)
		if err != nil {
			return m, err
		}
		if it.ticket != nil {
			if document, err = s.inUse(document); err != nil {
				return m, err
			}
		}
		m.Documents = append(m.Documents, document)
	}
	if m.StagesOff, err = s.stagesOff(it, m.Idea, run); err != nil {
		return m, err
	}
	if m.Repositories, m.Agreements, err = s.readBy(appID); err != nil {
		return m, err
	}
	if run.Stage == contracts.StageKeySlicing {
		stays, _, err := s.parted(it, run)
		if err != nil {
			return m, err
		}
		if len(stays) > 0 {
			m.Stays = &stays
		}
	}
	if it.idea != nil && app.Menu != nil {
		today, _ := withoutAdded(*app.Menu, it.idea.Id, nil)
		m.Menu = &today
	}
	if m.Drawn, err = s.drawnMaterial(it, m.Idea, run); err != nil {
		return m, err
	}
	attached, err := s.forAgent(it)
	if err != nil {
		return m, err
	}
	m.Attachments = &attached
	if err := s.proofMaterial(&m, it, run, job, app); err != nil {
		return m, err
	}
	return m, s.answered(&m, it)
}

// drawnMaterial are the drawn screens that a job works on or builds.
func (s *step) drawnMaterial(it item, idea *contracts.Idea, run contracts.StageRun) (*[]contracts.DrawnFile, error) {
	if idea == nil || it.ticket == nil && run.Stage != contracts.StageKeyScreens {
		return nil, nil
	}
	rows, err := s.rowsOf(idea.Id)
	if err != nil {
		return nil, err
	}
	if it.ticket != nil {
		rows = slices.DeleteFunc(slices.Clone(rows), func(row contracts.MapRow) bool { return !slices.Contains(it.ticket.Covers.ScreenIds, row.Id) })
	}
	files, err := s.drawnFor(*idea, rows)
	if err != nil || len(files) == 0 {
		return nil, err
	}
	return &files, nil
}

// withWritten are the documents that a run read, with those that it wrote in the
// place of their older text.
func withWritten(run contracts.StageRun) []contracts.DocumentRef {
	wrote := func(r contracts.DocumentRef) bool {
		return slices.ContainsFunc(run.Wrote, func(w contracts.DocumentRef) bool { return w.DocumentId == r.DocumentId })
	}
	return append(slices.DeleteFunc(slices.Clone(run.Reads), wrote), run.Wrote...)
}

func toolsOf(here []contracts.ToolHere) (tools []agents.Tool) {
	for _, t := range here {
		tool := agents.Tool{Provider: t.Tool, Connected: t.Ready, SignedIn: t.Ready, SpacePassed: t.Ready, UsedUp: t.UsedUp}
		if t.Models != nil {
			tool.Models = map[contracts.ModelSize]string{
				contracts.ModelSizeSmall: text(t.Models.Small), contracts.ModelSizeStandard: text(t.Models.Standard), contracts.ModelSizeStrong: text(t.Models.Strong),
			}
		}
		tools = append(tools, tool)
	}
	return tools
}

// keepTools remembers the ready tools of the person, for what work will cost.
// A job that finds none ready leaves what was known.
func (s *step) keepTools(here []contracts.ToolHere) error {
	ready := readyTools(here)
	if len(ready) == 0 {
		return nil
	}
	person, err := store.Get[contracts.Person](s, s.person.Id)
	if err != nil {
		return err
	}
	// A job does not name every model of a tool. What was said stays.
	if person.Tools != nil {
		for i, one := range ready {
			j := slices.IndexFunc(*person.Tools, func(t contracts.ToolHere) bool { return t.Tool == one.Tool })
			if one.Listed == nil && j >= 0 {
				ready[i].Listed = (*person.Tools)[j].Listed
			}
		}
	}
	return s.saveTools(person, ready)
}

// readyTools are those that can take work. Whether a plan is used up at the
// moment does not matter for what is kept.
func readyTools(here []contracts.ToolHere) []contracts.ToolHere {
	ready := []contracts.ToolHere{}
	for _, t := range here {
		if t.Ready && t.Models != nil {
			t.UsedUp = false
			ready = append(ready, t)
		}
	}
	return ready
}

// cannotOpen says which repositories of a ticket somebody cannot open on their
// computer. Then they neither start nor accept it.
func (s *step) cannotOpen(ticket contracts.Ticket, person contracts.Person) error {
	now, err := store.Get[contracts.Person](s, person.Id)
	if err != nil || now.Unreachable == nil {
		return err
	}
	repositories, err := s.repositoriesOf(ticket.AppId)
	if err != nil {
		return err
	}
	ids := []string{}
	for _, r := range ticket.Repositories {
		if slices.Contains(*now.Unreachable, r.RepositoryId) {
			ids = append(ids, r.RepositoryId)
		}
	}
	if names := namesOf(repositories, ids); len(names) > 0 {
		return refuse(contracts.ErrorCodeNotAllowed, "This ticket changes "+strings.Join(names, " and ")+
			", and you have no access to it on this computer. Ask for access, or let somebody who has it do this.")
	}
	return nil
}

func (s *step) saveTools(person contracts.Person, ready []contracts.ToolHere) error {
	var before []contracts.ToolHere
	if person.Tools != nil {
		before = *person.Tools
	}
	if len(before) == 0 && len(ready) == 0 || reflect.DeepEqual(before, ready) {
		return nil
	}
	person.Tools = &ready
	for _, t := range ready {
		connect(&person, t.Tool, contracts.ToolConnectionStateConnected, s.Now().UTC())
	}
	return s.save(&person)
}

// ReportTools keeps what the runner says about the tools of its person. A tool
// that is no longer ready is gone.
func (s *Service) ReportTools(ctx context.Context, person contracts.Person, body contracts.ToolsReport) error {
	known, seen := s.toolKeys(), map[string]bool{}
	for _, t := range body.Tools {
		if !slices.Contains(known, t.Tool) || seen[t.Tool] || t.Listed != nil && len(*t.Listed) > 5000 ||
			t.Prices != nil && len(*t.Prices) > 5000 {
			return invalid("This is not a list of coding tools.")
		}
		seen[t.Tool] = true
	}
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		now, err := store.Get[contracts.Person](st, person.Id)
		if err != nil {
			return err
		}
		if body.Unreachable != nil && !slices.Equal(orNone(now.Unreachable), *body.Unreachable) {
			if len(*body.Unreachable) > 1000 {
				return invalid("These are too many repositories.")
			}
			now.Unreachable = body.Unreachable
			if err := st.save(&now); err != nil {
				return err
			}
		}
		return st.saveTools(now, readyTools(body.Tools))
	})
}

// setup chooses the agent, its tool and model, and its instructions.
func (s *step) setup(m *contracts.JobMaterial, job *contracts.Job, run contracts.StageRun, app contracts.App,
	here contracts.ToolsHere) error {
	runs, err := runsOf(s, run.ItemKind, run.ItemId)
	if err != nil {
		return err
	}
	task, before, err := s.triedBefore(*job)
	if err != nil {
		return err
	}
	rules, err := s.providerRules()
	if err != nil {
		return err
	}
	in := agents.Input{
		Job: agents.Job{
			Stage: run.Stage, Reader: job.Copy != nil && *job.Copy == copyReader, Ticket: m.Ticket,
			Tries: triesOf(runs, run.Stage, task, len(before)), Group: isGroup(task, contracts.TaskGroupGroup),
		},
		StrategyKey: run.StrategyKey, Strategy: run.Strategy,
	}
	for _, r := range m.Repositories {
		mine := job.RepositoryId != nil && *job.RepositoryId == r.Id
		reviewed := job.RepositoryId == nil && m.Ticket != nil && slices.ContainsFunc(m.Ticket.Repositories,
			func(one contracts.TicketRepository) bool { return one.RepositoryId == r.Id })
		if mine || reviewed {
			for _, name := range r.Languages {
				if !slices.Contains(in.Job.Languages, name) {
					in.Job.Languages = append(in.Job.Languages, name)
				}
			}
		}
	}
	if m.Idea != nil && m.Idea.Tries != nil {
		in.Job.TriesChoice = *m.Idea.Tries
	}
	limits := s.toolRules(app)
	in.App.Never, in.App.Tools, in.App.SkillsOff = limits.Commands.Never, map[string]bool{}, orNone(app.SkillsOff)
	if in.Skills, err = s.skillsOf(app.Id); err != nil {
		return err
	}
	for _, name := range orNone(limits.ToolsOff) {
		in.App.Tools[name] = false
	}
	team, err := s.teamOf(app.Id)
	if err != nil {
		return err
	}
	about := item{ticket: m.Ticket, idea: m.Idea}
	in.Job.Sizes = s.sizesWith(team, about.agents())
	kind, _ := s.agents.Work(in.Job)
	if one := agentFor(team, about.agents(), kind); one != nil {
		in.Agent = &agents.OwnAgent{Agent: *one}
	}
	if run.Stage == contracts.StageKeyPlan && !in.Job.Reader {
		m.Agents = toChoose(team, plannedAgents...)
	}
	in.App.Models, in.Person = stillOn(rules, app.Models), stillOn(rules, s.person.Models)
	in.Tools = toolsOf(allowed(rules, here.Tools))
	was := *job
	setup, err := s.choose(m, job, run, in, rules)
	if err != nil {
		return err
	}
	if len(here.Tools) > 0 {
		changed := isTrue(was.WaitsForPlan) != isTrue(job.WaitsForPlan)
		if setup.Waits == "" {
			move, moved := s.worksOn(job, choiceOf(setup), func(provider string) bool {
				return slices.ContainsFunc(in.Tools, func(t agents.Tool) bool { return t.Provider == provider && t.UsedUp })
			}, false)
			m.Move, m.Handover, changed = move, job.Handover, changed || moved
			used := []string{}
			for _, skill := range setup.Skills {
				used = append(used, skill.Key)
			}
			if !slices.Equal(used, orNone(job.Skills)) {
				job.Skills, changed = &used, true
			}
		}
		if changed {
			if err := s.save(job); err != nil {
				return err
			}
		}
	}
	m.Agent, m.Tool, m.Model, m.Effort = setup.Agent.Value, setup.Tool.Value, setup.Model.Value, setup.Effort.Value
	if setup.Waits != "" {
		m.Waits = &setup.Waits
	}
	m.Instructions = setup.Instructions().TextForRunner()
	m.ToolRules = withoutTools(limits, setup.Tools)
	return nil
}

// stagesOff are the stages before this one that were left out on purpose, so
// that no agent looks for their documents.
func (s *step) stagesOff(it item, idea *contracts.Idea, run contracts.StageRun) ([]contracts.StageKey, error) {
	off := []contracts.StageKey{}
	if idea != nil {
		for _, stage := range ideaOrder {
			if it.ticket == nil && stage == run.Stage {
				return off, nil
			}
			if !ideaStageOn(*idea, run.Strategy, stage) {
				off = append(off, stage)
			}
		}
	}
	if it.ticket == nil {
		return off, nil
	}
	w, err := s.ticketWork(it.ticket.Id)
	if err != nil {
		return off, err
	}
	for _, stage := range ticketOrder {
		if stage == run.Stage {
			break
		}
		if !w.stageOn(stage) {
			off = append(off, stage)
		}
	}
	return off, nil
}

func wishKey(cardID string) string { return "wish/" + cardID }

// answered adds what people have answered about this item, the oldest first.
func (s *step) answered(m *contracts.JobMaterial, it item) error {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	for _, card := range cards {
		wait, err := unsettled(s, card)
		if err != nil {
			return err
		}
		done := card.State == contracts.DecisionStateDone && card.Answer != nil
		if wait || !done && card.State != contracts.DecisionStateSentBack {
			continue
		}
		if card.Kind == contracts.DecisionKindQuestions && done && !isPlanCard(card) {
			each, _ := eachAnswer(card, *card.Answer)
			m.Answers = append(m.Answers, each...)
		}
		if card.Kind != contracts.DecisionKindAccess && card.Kind != contracts.DecisionKindFile {
			continue
		}
		body, err := s.Report(wishKey(card.Id), 0)
		if err != nil {
			return err
		}
		if body == nil {
			continue
		}
		wish := contracts.AnsweredWish{Allowed: done && *card.Answer == "yes"}
		if err := json.Unmarshal(body, &wish.Wish); err != nil {
			return err
		}
		m.Wishes = append(m.Wishes, wish)
	}
	return nil
}

func briefingKey(jobID string) string { return "briefing/" + jobID }

// KeepBriefing keeps what an agent was told, before it starts. Sent twice, the
// first one stays.
func (s *Service) KeepBriefing(ctx context.Context, person contracts.Person, jobID, token string,
	body contracts.NewBriefing) (kept contracts.Briefing, err error) {
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		if _, err := st.running(jobID, body.Delivery, token); err != nil {
			return err
		}
		before, err := st.Report(briefingKey(jobID), body.Delivery)
		if err != nil {
			return err
		}
		if before != nil {
			return json.Unmarshal(before, &kept)
		}
		kept = contracts.Briefing{JobId: jobID, Delivery: body.Delivery, Time: st.Now().UTC(), Entries: body.Entries}
		encoded, err := json.Marshal(kept)
		if err != nil {
			return err
		}
		return st.KeepReport(briefingKey(jobID), body.Delivery, encoded)
	})
	return kept, err
}

// Briefings lists what the agent was told in each delivery of a job.
func (s *Service) Briefings(jobID string) ([]contracts.Briefing, error) {
	job, err := store.Get[contracts.Job](s.Store, jobID)
	if err != nil {
		return nil, err
	}
	all := []contracts.Briefing{}
	for number := range job.Delivery {
		body, err := s.Store.Report(briefingKey(jobID), number+1)
		if err != nil {
			return nil, err
		}
		if body == nil {
			continue
		}
		var one contracts.Briefing
		if err := json.Unmarshal(body, &one); err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return slices.Clip(all), nil
}

// readBy are the repositories of an app, and then those of other apps that they
// call or are called by. Agents only read the others.
func (s *step) readBy(appID string) ([]contracts.Repository, []contracts.Agreement, error) {
	all, err := store.List[contracts.Repository](s, store.Of{})
	if err != nil {
		return nil, nil, err
	}
	own := slices.DeleteFunc(slices.Clone(all), func(r contracts.Repository) bool { return r.AppId != appID })
	agreements, err := s.agreementsOf(own)
	for _, r := range all {
		if r.AppId != appID && slices.ContainsFunc(agreements, func(a contracts.Agreement) bool {
			return a.FromRepositoryId == r.Id || a.ToRepositoryId == r.Id
		}) {
			own = append(own, r)
		}
	}
	return append([]contracts.Repository{}, own...), agreements, err
}

// agreementsOf is what these repositories call, and by what they are called.
func (s *step) agreementsOf(repositories []contracts.Repository) ([]contracts.Agreement, error) {
	all, err := store.List[contracts.Agreement](s, store.Of{})
	return append([]contracts.Agreement{}, slices.DeleteFunc(all, func(a contracts.Agreement) bool {
		return isTrue(a.Removed) ||
			!slices.ContainsFunc(repositories, func(r contracts.Repository) bool { return r.Id == a.FromRepositoryId || r.Id == a.ToRepositoryId })
	})...), err
}

func orNone[T any](list *[]T) []T {
	if list == nil {
		return nil
	}
	return *list
}
