package work

import (
	"cmp"
	"context"
	"reflect"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	mostSkillName = 80
	mostSkillWhen = 200
	mostSamples   = 5
	// enoughWork is how much has to be finished before a share says anything.
	enoughWork = 10
	// usesSince is how long back the uses of a skill are counted.
	usesSince = 30 * 24 * time.Hour
)

// skillsOf are the skills that a team made for an app, without deleted ones.
func (s *step) skillsOf(appID string) ([]contracts.Skill, error) {
	all, err := store.List[contracts.Skill](s, store.Of{Kind: string(contracts.ObjectKindApp), ID: appID})
	return slices.DeleteFunc(all, func(k contracts.Skill) bool { return isTrue(k.Removed) }), err
}

// builtInSkills are those that the library shows. What only Asmodeus itself
// uses is not among them.
func (s *Service) builtInSkills() []contracts.SkillDefault {
	return slices.DeleteFunc(slices.Clone(s.defaults.Agents.Skills), func(k contracts.SkillDefault) bool { return k.Agent != nil })
}

func (s *Service) builtInSkill(key string) (contracts.SkillDefault, bool) {
	all := s.builtInSkills()
	i := slices.IndexFunc(all, func(k contracts.SkillDefault) bool { return k.Key == key })
	if i < 0 {
		return contracts.SkillDefault{}, false
	}
	return all[i], true
}

// library is what the lines of the skills of an app are made from.
type library struct {
	team []contracts.Agent
	off  []string
	uses map[string]use
}

// use counts the pieces of work with a skill.
type use struct{ all, finished, right int }

func (s *step) library(app contracts.App) (l library, err error) {
	if l.team, err = s.teamOf(app.Id); err != nil {
		return l, err
	}
	l.off = orNone(app.SkillsOff)
	l.uses, err = s.usesOf(app.Id)
	return l, err
}

// usesOf counts for each skill the work of the last days. One stage of one item
// is a piece of work, however often it was tried. It was right at the first try
// when no check sent it back.
func (s *step) usesOf(appID string) (map[string]use, error) {
	jobs, err := store.List[contracts.Job](s, store.Of{})
	if err != nil {
		return nil, err
	}
	since := s.Now().Add(-usesSince)
	jobs = slices.DeleteFunc(jobs, func(j contracts.Job) bool { return len(orNone(j.Skills)) == 0 || j.CreatedAt.Before(since) })
	if len(jobs) == 0 {
		return nil, nil
	}
	mine := map[string]bool{}
	tickets, err := store.List[contracts.Ticket](s, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, t := range tickets {
		mine[t.Id] = t.AppId == appID
	}
	ideas, err := store.List[contracts.Idea](s, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, i := range ideas {
		mine[i.Id] = i.AppId == appID
	}
	runs, err := store.List[contracts.StageRun](s, store.Of{})
	if err != nil {
		return nil, err
	}
	type piece struct {
		item  string
		stage contracts.StageKey
	}
	of := map[string]piece{}
	last, back := map[piece]contracts.StageRun{}, map[piece]bool{}
	for _, run := range runs {
		at := piece{run.ItemId, run.Stage}
		of[run.Id] = at
		if run.Attempt >= last[at].Attempt {
			last[at] = run
		}
		if why := text(run.Reason); run.SentBack && (strings.HasPrefix(why, rework) || strings.HasPrefix(why, trialWas)) {
			back[at] = true
		}
	}
	seen, uses := map[string]map[piece]bool{}, map[string]use{}
	for _, job := range jobs {
		at, known := of[job.StageRunId]
		if !known || !mine[at.item] {
			continue
		}
		for _, key := range *job.Skills {
			if seen[key] == nil {
				seen[key] = map[piece]bool{}
			}
			if seen[key][at] {
				continue
			}
			seen[key][at] = true
			one := uses[key]
			one.all++
			if last[at].State == contracts.StageRunStateDone && !last[at].SentBack {
				one.finished++
				if !back[at] {
					one.right++
				}
			}
			uses[key] = one
		}
	}
	return uses, nil
}

// line is one skill as the library shows it.
func (s *Service) line(l library, one contracts.SkillLine) contracts.SkillLine {
	one.Always, one.Agents = []string{}, []string{}
	for _, agent := range s.agents.AlwaysHave(one.Key) {
		one.Always = append(one.Always, string(agent))
	}
	for _, base := range s.agents.Agents() {
		agent := contracts.Agent{Key: string(base.Key)}
		if i := slices.IndexFunc(l.team, func(a contracts.Agent) bool { return a.Key == agent.Key }); i >= 0 {
			agent = l.team[i]
		}
		if slices.Contains(one.Always, agent.Key) || slices.Contains(s.skillsGiven(agent), one.Key) {
			one.Agents = append(one.Agents, agent.Key)
		}
	}
	for _, agent := range l.team {
		if agent.CopyOf != nil && agent.State != contracts.AgentStateDraft &&
			(slices.Contains(one.Always, string(*agent.CopyOf)) || slices.Contains(s.skillsGiven(agent), one.Key)) {
			one.Agents = append(one.Agents, agent.Key)
		}
	}
	count := l.uses[one.Key]
	one.Uses, one.Finished = count.all, count.finished
	if count.finished >= enoughWork {
		one.RightFirst = new((count.right*100 + count.finished/2) / count.finished)
	}
	return one
}

func (s *Service) skillsGiven(agent contracts.Agent) []string {
	if agent.Setup.Skills != nil {
		return *agent.Setup.Skills
	}
	base, _ := s.builtIn(agent)
	return base.Skills
}

func (s *Service) builtInLine(l library, skill contracts.SkillDefault) contracts.SkillLine {
	state := contracts.SkillStateInUse
	if slices.Contains(l.off, skill.Key) {
		state = contracts.SkillStateOff
	}
	return s.line(l, contracts.SkillLine{
		Key: skill.Key, Name: skill.Name, About: skill.About, When: skill.When,
		Source: contracts.SkillLineSourceBuiltIn, State: state,
	})
}

func (s *Service) ownLine(l library, skill contracts.Skill) contracts.SkillLine {
	return s.line(l, contracts.SkillLine{
		Key: skill.Id, Name: skill.Name, About: firstWords(skill), When: skill.When, Source: contracts.SkillLineSourceOwn,
		State: skill.State, Revision: skill.Revision, ById: &skill.ById,
	})
}

// firstWords is the first line of the text that is not a heading.
func firstWords(skill contracts.Skill) string {
	for line := range strings.Lines(skill.Text) {
		if line = strings.TrimSpace(line); line != "" && !strings.HasPrefix(line, "#") {
			return short(strings.TrimSpace(strings.TrimLeft(line, "-* ")), 160)
		}
	}
	return skill.When
}

func ownDraftOfOthers(who access.Asker, skill contracts.Skill) bool {
	return skill.State == contracts.SkillStateDraft && skill.ById != who.Person.Id
}

// Skills is the library of an app.
func (s *Service) Skills(who access.Asker, appID string) ([]contracts.SkillLine, error) {
	st := s.looksAt(who.Person)
	app, err := store.Get[contracts.App](st, appID)
	if err != nil {
		return nil, err
	}
	l, err := st.library(app)
	if err != nil {
		return nil, err
	}
	own, err := st.skillsOf(appID)
	if err != nil {
		return nil, err
	}
	all := []contracts.SkillLine{}
	for _, one := range own {
		if !ownDraftOfOthers(who, one) {
			all = append(all, s.ownLine(l, one))
		}
	}
	for _, one := range s.builtInSkills() {
		all = append(all, s.builtInLine(l, one))
	}
	slices.SortStableFunc(all, func(a, b contracts.SkillLine) int {
		return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return all, nil
}

// Skill is one skill with its text.
func (s *Service) Skill(who access.Asker, appID, key string) (page contracts.SkillPage, err error) {
	st := s.looksAt(who.Person)
	app, err := store.Get[contracts.App](st, appID)
	if err != nil {
		return page, err
	}
	l, err := st.library(app)
	if err != nil {
		return page, err
	}
	if built, ok := s.builtInSkill(key); ok {
		return contracts.SkillPage{
			Line: s.builtInLine(l, built), Text: s.agents.SkillText(key), Samples: built.Samples, Versions: []contracts.SkillVersion{},
		}, nil
	}
	skill, err := st.ownSkill(who, appID, key)
	if err != nil {
		return page, err
	}
	return contracts.SkillPage{Line: s.ownLine(l, skill), Text: skill.Text, Samples: skill.Samples, Versions: skill.Versions}, nil
}

func (s *step) ownSkill(who access.Asker, appID, key string) (contracts.Skill, error) {
	skill, err := store.Get[contracts.Skill](s, key)
	if err == nil && (skill.AppId != appID || isTrue(skill.Removed) || ownDraftOfOthers(who, skill)) {
		err = store.ErrNotFound
	}
	return skill, err
}

// changesSkills does something with the skills of an app that is in use.
func (s *Service) changesSkills(ctx context.Context, who access.Asker, appID string, command contracts.EventCommand, do func(*step, contracts.App) error) error {
	return s.do(ctx, who.Person, command, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		return do(st, app)
	})
}

// MakeSkill makes a draft. Only its maker sees it, and no agent gets it.
func (s *Service) MakeSkill(ctx context.Context, who access.Asker, appID string, body contracts.NewSkill) (page contracts.SkillPage, err error) {
	var id string
	err = s.changesSkills(ctx, who, appID, contracts.EventCommandCreate, func(st *step, _ contracts.App) error {
		skill := contracts.Skill{AppId: appID, ById: who.Person.Id, State: contracts.SkillStateDraft, Versions: []contracts.SkillVersion{}}
		if err := st.writeSkill(who, &skill, body); err != nil {
			return err
		}
		if err := st.save(&skill); err != nil {
			return err
		}
		id = skill.Id
		return nil
	})
	if err != nil {
		return page, err
	}
	return s.Skill(who, appID, id)
}

// writeSkill checks the words of a skill. A draft may still be empty.
func (s *step) writeSkill(who access.Asker, skill *contracts.Skill, body contracts.NewSkill) error {
	name, when := strings.Join(strings.Fields(body.Name), " "), strings.Join(strings.Fields(text(body.When)), " ")
	words := strings.TrimSpace(text(body.Text))
	if name == "" || utf8.RuneCountInString(name) > mostSkillName {
		return invalid("Give the skill a short name.")
	}
	if utf8.RuneCountInString(when) > mostSkillWhen {
		return invalid("Say in one sentence what the skill is for.")
	}
	if utf8.RuneCountInString(words) > mostInstructions {
		return invalid("This skill is too long. A short one helps more.")
	}
	samples := []string{}
	for _, one := range body.Samples {
		if one = strings.Join(strings.Fields(one), " "); one != "" {
			samples = append(samples, one)
		}
	}
	if len(samples) > mostSamples {
		return invalid("A few sample tasks are enough.")
	}
	for _, one := range append([]string{name, when, words}, samples...) {
		if cover(one) != one {
			return invalid("There is a key or a password in this skill. Take it out.")
		}
	}
	own, err := s.skillsOf(skill.AppId)
	if err != nil {
		return err
	}
	taken := slices.ContainsFunc(s.builtInSkills(), func(k contracts.SkillDefault) bool { return strings.EqualFold(k.Name, name) }) ||
		slices.ContainsFunc(own, func(k contracts.Skill) bool {
			return k.Id != skill.Id && !ownDraftOfOthers(who, k) && strings.EqualFold(k.Name, name)
		})
	if taken {
		return refuse(contracts.ErrorCodeWrongStep, "There is already a skill with the name “"+name+"”. Choose another name.")
	}
	skill.Name, skill.When, skill.Text, skill.Samples = name, when, words, samples
	return nil
}

// ChangeSkill changes an own skill, or lets agents have a draft.
func (s *Service) ChangeSkill(ctx context.Context, who access.Asker, appID, key string, body contracts.SkillChange) (page contracts.SkillPage, err error) {
	if _, ok := s.builtInSkill(key); ok {
		return page, refuse(contracts.ErrorCodeWrongStep, "This skill is built in. Make a copy and change that.")
	}
	err = s.changesSkills(ctx, who, appID, contracts.EventCommandChange, func(st *step, _ contracts.App) error {
		skill, err := st.ownSkill(who, appID, key)
		if err != nil {
			return err
		}
		if skill.Revision != body.Revision {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody else changed this skill in the meantime. Look at it again.")
		}
		was := skill
		if err := st.writeSkill(who, &skill, contracts.NewSkill{Name: body.Name, When: body.When, Text: body.Text, Samples: body.Samples}); err != nil {
			return err
		}
		begins := skill.State == contracts.SkillStateDraft && isTrue(body.Use)
		if begins {
			skill.State = contracts.SkillStateInUse
		}
		if reflect.DeepEqual(was, skill) {
			return nil
		}
		if skill.State != contracts.SkillStateDraft {
			if skill.When == "" || skill.Text == "" {
				return invalid("Say what the skill is for, and write its text.")
			}
			if n := body.Restored; n != nil && !slices.ContainsFunc(skill.Versions, func(v contracts.SkillVersion) bool {
				return v.Number == *n && v.Name == skill.Name && v.When == skill.When && v.Text == skill.Text
			}) {
				return invalid("This is not how that version was.")
			}
			if begins || was.Name != skill.Name || was.When != skill.When || was.Text != skill.Text {
				skill.Versions = append(slices.Clone(skill.Versions), contracts.SkillVersion{
					Number: len(skill.Versions) + 1, At: st.Now(), ById: who.Person.Id, Name: skill.Name, When: skill.When, Text: skill.Text,
					Note: optionalText(cover(strings.TrimSpace(text(body.Note)))), Restored: body.Restored,
				})
			}
		}
		return st.save(&skill)
	})
	if err != nil {
		return page, err
	}
	return s.Skill(who, appID, key)
}

// SwitchSkill turns a skill off for all agents of an app, or on again.
func (s *Service) SwitchSkill(ctx context.Context, who access.Asker, appID, key string, body contracts.SkillSwitch) (page contracts.SkillPage, err error) {
	err = s.changesSkills(ctx, who, appID, contracts.EventCommandChange, func(st *step, app contracts.App) error {
		if _, ok := s.builtInSkill(key); ok {
			if len(s.agents.AlwaysHave(key)) > 0 {
				return refuse(contracts.ErrorCodeWrongStep, "The agents need this skill for their work. It stays on.")
			}
			off := slices.DeleteFunc(slices.Clone(orNone(app.SkillsOff)), func(k string) bool { return k == key })
			if body.TurnedOff {
				off = append(off, key)
				slices.Sort(off)
			}
			if slices.Equal(off, orNone(app.SkillsOff)) {
				return nil
			}
			app.SkillsOff = &off
			return st.save(&app)
		}
		skill, err := st.ownSkill(who, appID, key)
		if err != nil {
			return err
		}
		if skill.State == contracts.SkillStateDraft {
			return refuse(contracts.ErrorCodeWrongStep, "This is a draft. No agent uses it.")
		}
		to := contracts.SkillStateInUse
		if body.TurnedOff {
			to = contracts.SkillStateOff
		}
		if skill.State == to {
			return nil
		}
		skill.State = to
		return st.save(&skill)
	})
	if err != nil {
		return page, err
	}
	return s.Skill(who, appID, key)
}

// DeleteSkill takes an own skill from all agents and out of the library.
func (s *Service) DeleteSkill(ctx context.Context, who access.Asker, appID, key string) ([]contracts.SkillLine, error) {
	if _, ok := s.builtInSkill(key); ok {
		return nil, refuse(contracts.ErrorCodeWrongStep, "This skill is built in. Turn it off instead.")
	}
	err := s.changesSkills(ctx, who, appID, contracts.EventCommandChange, func(st *step, _ contracts.App) error {
		skill, err := st.ownSkill(who, appID, key)
		if err != nil {
			return err
		}
		team, err := st.teamOf(appID)
		if err != nil {
			return err
		}
		for _, agent := range team {
			if !slices.Contains(orNone(agent.Setup.Skills), key) {
				continue
			}
			left := slices.DeleteFunc(slices.Clone(*agent.Setup.Skills), func(k string) bool { return k == key })
			agent.Setup.Skills = &left
			if base, _ := s.builtIn(agent); slices.Equal(left, base.Skills) {
				agent.Setup.Skills = nil
			}
			if agent.State != contracts.AgentStateDraft {
				st.addVersion(&agent, new("The skill “"+skill.Name+"” was deleted"), nil)
			}
			if err := st.save(&agent); err != nil {
				return err
			}
		}
		skill.Removed = new(true)
		return st.save(&skill)
	})
	if err != nil {
		return nil, err
	}
	return s.Skills(who, appID)
}

// AskAboutSkill leaves a message for the agents of the person, in a chat of its
// own. The answer is a text, and nothing is saved.
func (s *Service) AskAboutSkill(ctx context.Context, who access.Asker, appID string, body contracts.AboutSkill) (one contracts.Message, err error) {
	err = s.changesSkills(ctx, who, appID, contracts.EventCommandCreate, func(st *step, _ contracts.App) error {
		about := contracts.AboutInstructions{Key: "skill", Skill: new(true), Instructions: text(body.Skill), Text: body.Text}
		if strings.TrimSpace(about.Instructions) == "" {
			about.Instructions = agents.EmptySkill
		}
		one, err = st.askAbout(who, appID, about)
		return err
	})
	return one, err
}

// skillSettings are the parts of an own skill that Activity shows.
func skillSettings(skill contracts.Skill) []setting {
	key := contracts.SettingKeySkill
	return []setting{
		{key, "added", skill.State != contracts.SkillStateDraft},
		{key, "name", skill.Name},
		{key, "when", skill.When},
		{key, "text", skill.Text},
		{key, "off", skill.State == contracts.SkillStateOff},
		{key, "deleted", isTrue(skill.Removed)},
	}
}

// restoreSkill sets one part back, for a built-in skill whether it is off.
func (s *Service) restoreSkill(ctx context.Context, who access.Asker, event contracts.Event, change contracts.SettingChange) error {
	part := text(change.Part)
	if event.Object == contracts.ObjectKindApp {
		off, err := before[bool](change)
		if err == nil {
			_, err = s.SwitchSkill(ctx, who, event.Id, part, contracts.SkillSwitch{TurnedOff: off})
		}
		return err
	}
	skill, err := store.Get[contracts.Skill](s.Store, event.Id)
	if err != nil {
		return err
	}
	switch part {
	case "deleted":
		return s.changesSkills(ctx, who, skill.AppId, contracts.EventCommandChange, func(st *step, _ contracts.App) error {
			gone, err := store.Get[contracts.Skill](st, event.Id)
			if err != nil {
				return err
			}
			deleted, err := before[bool](change)
			if err != nil || deleted {
				return cmp.Or(err, store.ErrNotFound)
			}
			gone.Removed = nil
			// Somebody may have used its name since.
			if err := st.writeSkill(who, &gone, contracts.NewSkill{Name: gone.Name, When: &gone.When, Text: &gone.Text, Samples: gone.Samples}); err != nil {
				return err
			}
			return st.save(&gone)
		})
	case "off":
		off, err := before[bool](change)
		if err == nil {
			_, err = s.SwitchSkill(ctx, who, skill.AppId, skill.Id, contracts.SkillSwitch{TurnedOff: off})
		}
		return err
	}
	old, err := before[string](change)
	if err != nil {
		return err
	}
	to := contracts.SkillChange{Revision: skill.Revision, Name: skill.Name, When: &skill.When, Text: &skill.Text, Samples: skill.Samples}
	switch part {
	case "name":
		to.Name = old
	case "when":
		to.When = &old
	case "text":
		to.Text = &old
	default:
		return store.ErrNotFound
	}
	_, err = s.ChangeSkill(ctx, who, skill.AppId, skill.Id, to)
	return err
}
