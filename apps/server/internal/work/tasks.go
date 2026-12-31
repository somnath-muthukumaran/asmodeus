package work

import (
	"maps"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// sideBySide is how many tasks of a ticket are built at once.
const sideBySide = 3

// tasksOf lists the tasks of a ticket that are part of its work.
func (s *step) tasksOf(ticketID string) ([]contracts.Task, error) {
	return store.List[contracts.Task](s, of(contracts.ItemKindTicket, ticketID))
}

// AgreementsOfTicket lists the agreements that the tasks of a ticket are built to.
func (s *Service) AgreementsOfTicket(ticketID string) ([]contracts.Agreement, error) {
	tasks, err := store.List[contracts.Task](s.Store, of(contracts.ItemKindTicket, ticketID))
	if err != nil {
		return nil, err
	}
	all, err := store.List[contracts.Agreement](s.Store, store.Of{})
	return append([]contracts.Agreement{}, slices.DeleteFunc(all, func(a contracts.Agreement) bool {
		return !slices.ContainsFunc(tasks, func(t contracts.Task) bool {
			return t.State != contracts.TaskStateStopped && slices.Contains(t.AgreementIds, a.Id)
		})
	})...), err
}

// circle names a key that depends on itself, or one that is not known.
func circle(needs map[string][]string) (string, bool) {
	state := map[string]int{}
	var visit func(string) string
	visit = func(key string) string {
		if state[key] == 2 {
			return ""
		}
		if state[key] == 1 {
			return "“" + key + "” waits for itself."
		}
		state[key] = 1
		for _, next := range needs[key] {
			if _, known := needs[next]; !known {
				return "“" + key + "” needs “" + next + "”, which does not exist."
			}
			if problem := visit(next); problem != "" {
				return problem
			}
		}
		state[key] = 2
		return ""
	}
	keys := make([]string, 0, len(needs))
	for key := range needs {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	for _, key := range keys {
		if problem := visit(key); problem != "" {
			return problem, true
		}
	}
	return "", false
}

// reaches says whether one key waits for another.
func reaches(needs map[string][]string, from, to string) bool {
	return slices.ContainsFunc(needs[from], func(next string) bool { return next == to || reaches(needs, next, to) })
}

func checkTasks(tasks []contracts.HandedTask, ticket contracts.Ticket, agreements []contracts.Agreement) []string {
	needs := map[string][]string{}
	var found []string
	for _, t := range tasks {
		if _, twice := needs[t.Key]; twice || t.Key == "" {
			return []string{"Every task needs a key of its own."}
		}
		needs[t.Key] = t.DependsOn
		if !slices.ContainsFunc(ticket.Repositories, func(r contracts.TicketRepository) bool { return r.RepositoryId == t.RepositoryId }) {
			found = append(found, "Task “"+t.Key+"” changes a repository that is not part of the ticket.")
		}
		if _, err := contracts.NewTaskNumber("AB", 1, t.Part, 1); err != nil {
			found = append(found, err.Error())
		}
	}
	if len(tasks) == 0 {
		return []string{"The plan has no task."}
	}
	if problem, bad := circle(needs); bad {
		return append(found, problem)
	}
	found = append(found, clashes(tasks, needs)...)
	return append(found, agreementsFirst(tasks, needs, agreements)...)
}

// clashes names the files that two tasks would change at the same time.
func clashes(tasks []contracts.HandedTask, needs map[string][]string) []string {
	var found []string
	for i, a := range tasks {
		for _, b := range tasks[i+1:] {
			if a.RepositoryId != b.RepositoryId || reaches(needs, a.Key, b.Key) || reaches(needs, b.Key, a.Key) {
				continue
			}
			for _, file := range a.Files {
				if slices.ContainsFunc(b.Files, func(other string) bool { return sameFile(file, other) }) {
					found = append(found, "Tasks “"+a.Key+"” and “"+b.Key+"” would both change “"+file+"” at the same time.")
				}
			}
		}
	}
	return found
}

// sameFile also finds a file in a folder that is named as a whole, such as
// src/ or src/**.
func sameFile(a, b string) bool {
	plain := func(name string) string { return path.Clean("/" + strings.TrimRight(name, "*")) }
	a, b = plain(a), plain(b)
	inside := func(file, folder string) bool { return folder == "/" || strings.HasPrefix(file, folder+"/") }
	return a == b || inside(a, b) || inside(b, a)
}

// checkPlanWith refuses a change of one task that breaks what holds for a plan.
// Tasks that are done do not stand in its way.
func (s *step) checkPlanWith(changed contracts.Task) error {
	all, err := s.tasksOf(changed.TicketId)
	if err != nil {
		return err
	}
	number := map[string]string{}
	for _, t := range all {
		number[t.Id] = string(t.Number)
	}
	needs := map[string][]string{}
	var open []contracts.HandedTask
	for _, t := range all {
		if t.Id == changed.Id {
			t = changed
		}
		one := contracts.HandedTask{Key: string(t.Number), RepositoryId: t.RepositoryId, Files: t.Files}
		for _, id := range t.DependsOnIds {
			one.DependsOn = append(one.DependsOn, number[id])
		}
		needs[one.Key] = one.DependsOn
		if t.State != contracts.TaskStateDone && t.State != contracts.TaskStateStopped {
			open = append(open, one)
		}
	}
	if problem, bad := circle(needs); bad {
		return invalid(problem)
	}
	if found := clashes(open, needs); len(found) > 0 {
		return invalid(found[0] + " Let one wait for the other.")
	}
	ticket, err := store.Get[contracts.Ticket](s, changed.TicketId)
	if err != nil {
		return err
	}
	_, agreements, err := s.readBy(ticket.AppId)
	if err != nil {
		return err
	}
	if found := agreementsFirst(open, needs, agreements); len(found) > 0 {
		return invalid(found[0])
	}
	return nil
}

// agreementsFirst says which tasks would be built before the agreement that they
// rest on. The task that changes the file of an agreement settles it, and all
// others on its two sides wait for that one.
func agreementsFirst(tasks []contracts.HandedTask, needs map[string][]string, agreements []contracts.Agreement) []string {
	var found []string
	for _, a := range agreements {
		settles := slices.IndexFunc(tasks, func(t contracts.HandedTask) bool {
			return t.RepositoryId == a.ToRepositoryId && slices.Contains(t.Files, a.File)
		})
		if settles < 0 {
			continue
		}
		first := tasks[settles]
		for _, t := range tasks {
			if t.Key == first.Key || t.RepositoryId != a.ToRepositoryId && t.RepositoryId != a.FromRepositoryId ||
				reaches(needs, t.Key, first.Key) || reaches(needs, first.Key, t.Key) && t.RepositoryId == a.ToRepositoryId {
				continue
			}
			line := "Task “" + t.Key + "” has to wait for “" + first.Key + "”, which settles the agreement in “" + a.File + "”."
			if !slices.Contains(found, line) {
				found = append(found, line)
			}
		}
	}
	return found
}

// oneRepositoryEach finds tasks that change several repositories, and in a first
// plan the repositories that no task changes. Names of files are seen from the
// folder of their repository, so the name of the repository before them goes.
func oneRepositoryEach(tasks []contracts.HandedTask, names map[string]string, first bool) []string {
	var found []string
	left := maps.Clone(names)
	for i, t := range tasks {
		delete(left, t.RepositoryId)
		own := names[t.RepositoryId] + "/"
		if !slices.ContainsFunc(t.Files, func(file string) bool { return strings.HasPrefix(file, own) }) {
			continue
		}
		tasks[i].Files = make([]string, len(t.Files))
		for j, file := range t.Files {
			tasks[i].Files[j] = strings.TrimPrefix(file, own)
			for id, name := range names {
				if id != t.RepositoryId && strings.HasPrefix(file, name+"/") {
					found = append(found, "Task “"+t.Key+"” would change “"+file+"”, which is in another repository. One task changes one repository: give “"+name+"” a task of its own.")
				}
			}
		}
	}
	if first {
		for _, name := range left {
			found = append(found, "No task changes “"+name+"”, which belongs to this ticket.")
		}
	}
	slices.Sort(found)
	return slices.Compact(found)
}

// takePlan creates the tasks of a ticket plan, or says what is wrong with it.
func (s *step) takePlan(it item, reports []report) ([]string, error) {
	i := slices.IndexFunc(reports, func(r report) bool { return r.Tasks != nil || r.Batch != nil })
	if i < 0 {
		return nil, nil
	}
	if err := s.planAgents(it.ticket, reports[i].Agents); err != nil {
		return nil, err
	}
	if reports[i].Batch != nil {
		return s.takeBatch(it, reports[i])
	}
	handed := *reports[i].Tasks
	old, err := s.tasksOf(it.ticket.Id)
	if err != nil {
		return nil, err
	}
	if len(it.ticket.Repositories) > 1 {
		names := map[string]string{}
		for _, one := range it.ticket.Repositories {
			r, err := store.Get[contracts.Repository](s, one.RepositoryId)
			if err != nil {
				return nil, err
			}
			names[r.Id] = r.Name
		}
		if found := oneRepositoryEach(handed, names, len(old) == 0); len(found) > 0 {
			return found, nil
		}
	}
	_, agreements, err := s.readBy(it.ticket.AppId)
	if err != nil {
		return nil, err
	}
	if found := checkTasks(handed, *it.ticket, agreements); len(found) > 0 {
		return found, nil
	}
	_, err = s.makeTasks(it, handed, nil)
	return nil, err
}

// makeTasks puts the tasks of a new plan in the place of those that are not done.
// kinds says which of them are groups of a batch.
func (s *step) makeTasks(it item, handed []contracts.HandedTask, kinds []contracts.TaskGroup) ([]contracts.Task, error) {
	old, err := s.tasksOf(it.ticket.Id)
	if err != nil {
		return nil, err
	}
	_, agreements, err := s.readBy(it.ticket.AppId)
	if err != nil {
		return nil, err
	}
	app, err := store.Get[contracts.App](s, it.ticket.AppId)
	if err != nil {
		return nil, err
	}
	for _, t := range old {
		if t.State == contracts.TaskStateDone && isGrouped(t) {
			// The new list has its places again.
			t.State = contracts.TaskStateWorking
			if err := s.save(&t); err != nil {
				return nil, err
			}
		}
		if t.State != contracts.TaskStateDone && t.State != contracts.TaskStateStopped {
			t.State = contracts.TaskStateStopped
			if err := s.save(&t); err != nil {
				return nil, err
			}
		}
	}
	number, err := strconv.Atoi(it.ticket.Number[strings.LastIndex(it.ticket.Number, "-")+1:])
	if err != nil {
		return nil, err
	}
	ids := map[string]string{}
	made := make([]contracts.Task, len(handed))
	for i, h := range handed {
		taskNumber, err := contracts.NewTaskNumber(app.Key, number, h.Part, len(old)+i+1)
		if err != nil {
			return nil, err
		}
		made[i] = contracts.Task{
			Number: taskNumber, TicketId: it.ticket.Id, Part: h.Part, RepositoryId: h.RepositoryId,
			Title: optionalText(cover(strings.TrimSpace(plainTitle(text(h.Title))))),
			Files: append([]string{}, h.Files...), DependsOnIds: []string{}, AgreementIds: []string{},
			Flags: []contracts.Flag{}, State: contracts.TaskStateNotStarted,
		}
		if i < len(kinds) && kinds[i] != "" {
			made[i].Group = &kinds[i]
		}
		for _, a := range agreements {
			if a.FromRepositoryId == h.RepositoryId || a.ToRepositoryId == h.RepositoryId {
				made[i].AgreementIds = append(made[i].AgreementIds, a.Id)
			}
		}
		if err := s.save(&made[i]); err != nil {
			return nil, err
		}
		ids[h.Key] = made[i].Id
		if !slices.Contains(it.ticket.Parts, h.Part) {
			it.ticket.Parts = append(it.ticket.Parts, h.Part)
		}
	}
	for i, h := range handed {
		for _, key := range h.DependsOn {
			made[i].DependsOnIds = append(made[i].DependsOnIds, ids[key])
		}
		if len(h.DependsOn) > 0 {
			if err := s.save(&made[i]); err != nil {
				return nil, err
			}
		}
	}
	return made, s.save(it.ticket)
}

// buildState says for each task whether it was built in a run or is being built.
func (s *step) buildState(run contracts.StageRun) (built, running map[string]bool, open int, err error) {
	jobs, err := jobsOf(s, run.Id)
	built, running = map[string]bool{}, map[string]bool{}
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
			built[*job.TaskId] = true
		}
	}
	return built, running, open, err
}

// scheduleTasks gives a job to each task whose dependencies are done.
func (s *step) scheduleTasks(it item, run contracts.StageRun) error {
	tasks, err := s.tasksOf(it.ticket.Id)
	if err != nil {
		return err
	}
	built, running, open, err := s.buildState(run)
	if err != nil {
		return err
	}
	waits := func(id string) bool {
		return !built[id] && !slices.ContainsFunc(tasks, func(t contracts.Task) bool {
			return t.Id == id && t.State == contracts.TaskStateStopped
		})
	}
	for _, task := range tasks {
		if open >= sideBySide || task.State == contracts.TaskStateStopped || built[task.Id] || running[task.Id] ||
			slices.ContainsFunc(task.DependsOnIds, waits) {
			continue
		}
		if err := s.newJob(it, run, contracts.Job{TaskId: &task.Id, RepositoryId: &task.RepositoryId}); err != nil {
			return err
		}
		open++
	}
	return nil
}

// taskWaits says whether a job that nobody has begun must not begin yet: its task
// waits for another one, or another one is changing the same file. The plan may
// have been changed since the job was made.
func (s *step) taskWaits(job contracts.Job, run contracts.StageRun) (bool, error) {
	if job.TaskId == nil || job.Computer != nil || run.Stage != contracts.StageKeyBuild {
		return false, nil
	}
	tasks, err := s.tasksOf(run.ItemId)
	if err != nil {
		return false, err
	}
	built, _, _, err := s.buildState(run)
	if err != nil {
		return false, err
	}
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return false, err
	}
	i := slices.IndexFunc(tasks, func(t contracts.Task) bool { return t.Id == *job.TaskId })
	if i < 0 {
		return false, nil
	}
	own := tasks[i]
	if isGrouped(own) {
		// It got its job when what it waits for was done, and shares no file.
		return false, nil
	}
	return slices.ContainsFunc(tasks, func(t contracts.Task) bool {
		if t.Id == own.Id || t.State == contracts.TaskStateStopped {
			return false
		}
		if slices.Contains(own.DependsOnIds, t.Id) && !built[t.Id] {
			return true
		}
		begun := slices.ContainsFunc(jobs, func(j contracts.Job) bool {
			return j.End == nil && j.Computer != nil && j.TaskId != nil && *j.TaskId == t.Id
		})
		return begun && t.RepositoryId == own.RepositoryId && slices.ContainsFunc(own.Files, func(a string) bool {
			return slices.ContainsFunc(t.Files, func(b string) bool { return sameFile(a, b) })
		})
	}), nil
}

// buildComplete schedules what can be built and says whether nothing is missing.
func (s *step) buildComplete(it item, run contracts.StageRun) (bool, error) {
	if partBuild(run) {
		// Every task was built before.
		return true, nil
	}
	b, groups, err := s.batchOf(it.ticket.Id)
	if err != nil {
		return false, err
	}
	if b != nil && slices.ContainsFunc(groups, isGrouped) {
		return s.batchBuild(it, run, groups)
	}
	tasks, err := s.tasksOf(it.ticket.Id)
	if err != nil || len(tasks) == 0 {
		return err == nil, err
	}
	if err := s.scheduleTasks(it, run); err != nil {
		return false, err
	}
	built, _, open, err := s.buildState(run)
	missing := slices.ContainsFunc(tasks, func(t contracts.Task) bool {
		return t.State != contracts.TaskStateStopped && !built[t.Id]
	})
	return open == 0 && !missing, err
}

// setTask moves a task to a state, if it is not there already.
func (s *step) setTask(id string, state contracts.TaskState) error {
	task, err := store.Get[contracts.Task](s, id)
	if err != nil || task.State == state || task.State == contracts.TaskStateStopped {
		return err
	}
	step := contracts.Step{Object: contracts.StateObjectTask, From: string(task.State), To: string(state)}
	if contracts.CheckStep(step) != nil {
		task.State = contracts.TaskStateWorking
		if err := s.save(&task); err != nil || state == task.State {
			return err
		}
	}
	task.State = state
	return s.save(&task)
}
