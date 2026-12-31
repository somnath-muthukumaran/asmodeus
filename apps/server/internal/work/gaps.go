package work

import (
	"cmp"
	"context"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// gapsSince is how long back the searches of agents are counted.
	gapsSince    = 30 * 24 * time.Hour
	mostGapTitle = 100
	mostMissed   = 3
	// alike is how much of the words of two titles has to be the same.
	alike = 0.6
	// mostExtracts and extractSigns are how much of the pages one task gets.
	mostExtracts = 4
	extractSigns = 4000
	// fits is the least that a section has to have in common with a task.
	fits = 3
)

// belongs is where a page goes that an agent missed.
var belongs = map[contracts.AgentKey]string{
	contracts.AgentKeyShaper: "product", contracts.AgentKeyDesigner: "design", contracts.AgentKeyPlanner: "architecture",
	contracts.AgentKeyBuilder: "engineering", contracts.AgentKeyReviewer: "engineering", contracts.AgentKeyTester: "engineering",
}

// smallWords say nothing about what a text is about.
var smallWords = []string{
	"the", "and", "for", "are", "how", "what", "which", "when", "where", "who", "with", "from", "that", "this", "their", "its", "into",
	"does", "has", "have", "will", "can", "not", "all", "one", "our", "your", "shows", "show", "should", "must", "than", "then", "there",
}

// topicOf are the words that a text is about, each once.
func topicOf(words string) map[string]bool {
	found := map[string]bool{}
	for _, one := range strings.FieldsFunc(strings.ToLower(words), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }) {
		if len([]rune(one)) < 3 || slices.Contains(smallWords, one) {
			continue
		}
		if len([]rune(one)) > 4 {
			one = strings.TrimSuffix(one, "s")
		}
		found[one] = true
	}
	return found
}

func common(a, b map[string]bool) int {
	n := 0
	for one := range a {
		if b[one] {
			n++
		}
	}
	return n
}

// sameThing says whether two titles ask for the same page.
func sameThing(one, other string) bool {
	a, b := topicOf(one), topicOf(other)
	both := common(a, b)
	return both > 0 && float64(both) >= alike*float64(len(a)+len(b)-both)
}

// missed keeps what an agent looked for about the app and did not find. The same
// thing is counted together, and what a page is about is no gap.
func (s *step) missed(run contracts.StageRun, job contracts.Job, titles []string) error {
	if len(titles) == 0 || withoutAgent(job) {
		return nil
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return err
	}
	appID, err := it.appID(s)
	if err != nil {
		return err
	}
	all, err := store.List[contracts.KnowledgeGap](s, store.Of{Kind: string(contracts.ObjectKindApp), ID: appID})
	if err != nil {
		return err
	}
	pages, err := s.pagesOf(appID)
	if err != nil {
		return err
	}
	agent, _ := s.agents.Work(agents.Job{Stage: run.Stage, Reader: job.Copy != nil && *job.Copy == copyReader})
	search := contracts.GapSearch{JobId: job.Id, At: s.Now().UTC(), Agent: agent, ItemKind: run.ItemKind, ItemId: run.ItemId}
	for _, title := range titles[:min(len(titles), mostMissed)] {
		title = short(strings.Trim(cover(title), " .,;:\"“”"), mostGapTitle)
		if len(topicOf(title)) == 0 || slices.ContainsFunc(pages, func(p contracts.Page) bool { return sameThing(p.Title, title) }) {
			continue
		}
		i := slices.IndexFunc(all, func(g contracts.KnowledgeGap) bool { return sameThing(g.Title, title) })
		if i < 0 {
			all = append(all, contracts.KnowledgeGap{AppId: appID, Title: title, Folder: belongs[agent], Searches: []contracts.GapSearch{}})
			i = len(all) - 1
		}
		if slices.ContainsFunc(all[i].Searches, func(g contracts.GapSearch) bool { return g.JobId == job.Id }) {
			continue
		}
		all[i].Searches = append(slices.Clone(all[i].Searches), search)
		if err := s.save(&all[i]); err != nil {
			return err
		}
	}
	return nil
}

// openGaps are what agents missed in the last days, the most missed first.
func (s *step) openGaps(appID string) ([]contracts.KnowledgeGapLine, error) {
	all, err := store.List[contracts.KnowledgeGap](s, store.Of{Kind: string(contracts.ObjectKindApp), ID: appID})
	if err != nil {
		return nil, err
	}
	since, lines := s.Now().Add(-gapsSince), []contracts.KnowledgeGapLine{}
	for _, g := range all {
		if isTrue(g.Dismissed) || g.PageId != nil {
			continue
		}
		line := contracts.KnowledgeGapLine{
			Id: g.Id, Revision: g.Revision, Title: g.Title, Folder: g.Folder, Agents: []contracts.AgentKey{}, AssignedId: g.AssignedId,
		}
		for _, one := range g.Searches {
			if one.At.After(line.LastAt) {
				line.LastAt = one.At
			}
			if one.At.Before(since) {
				continue
			}
			line.Count++
			if !slices.Contains(line.Agents, one.Agent) {
				line.Agents = append(line.Agents, one.Agent)
			}
		}
		if line.Count == 0 && g.AssignedId == nil {
			continue
		}
		if g.MessageId != nil {
			asked, err := store.Get[contracts.Message](s, *g.MessageId)
			if err != nil {
				return nil, err
			}
			switch stepOf(asked) {
			case contracts.MessageStepFailed, contracts.MessageStepStopped:
				line.Failed = asked.NoAnswerBecause
			case contracts.MessageStepDone:
			default:
				line.Writing = true
			}
		}
		lines = append(lines, line)
	}
	slices.SortStableFunc(lines, func(a, b contracts.KnowledgeGapLine) int {
		return cmp.Or(cmp.Compare(b.Count, a.Count), b.LastAt.Compare(a.LastAt))
	})
	return lines, nil
}

func (s *step) gap(appID, id string) (contracts.KnowledgeGap, error) {
	one, err := store.Get[contracts.KnowledgeGap](s, id)
	if err == nil && one.AppId != appID {
		err = store.ErrNotFound
	}
	return one, err
}

// ChangeGap dismisses what is missing, brings it back, or asks somebody to write
// the page.
func (s *Service) ChangeGap(ctx context.Context, who access.Asker, appID, id string, body contracts.GapChange) (contracts.KnowledgeTree, error) {
	return s.changesKnowledge(ctx, who, appID, contracts.EventCommandChange, func(st *step) error {
		one, err := st.gap(appID, id)
		if err != nil {
			return err
		}
		if one.PageId != nil {
			return refuse(contracts.ErrorCodeWrongStep, "There is a page for it now.")
		}
		if body.Dismissed != nil {
			// Undo comes right after it, and needs no newer revision.
			one.Dismissed = body.Dismissed
		} else if one.Revision != body.Revision {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody else changed this in the meantime. Look at it again.")
		}
		if body.AssignedId != nil {
			other, err := store.Get[contracts.Person](st, *body.AssignedId)
			if err != nil || other.Status != contracts.PersonStatusActive {
				return invalid("This person cannot write the page. Choose somebody else.")
			}
			if one.AssignedId == nil || *one.AssignedId != other.Id {
				one.AssignedId, one.AssignedById, one.AssignedAt = &other.Id, &who.Person.Id, new(st.Now().UTC())
			}
		}
		return st.save(&one)
	})
}

// DraftGap asks an agent to write the page that is missing. It works on the
// computer of the person, in a chat that no list shows.
func (s *Service) DraftGap(ctx context.Context, who access.Asker, appID, id string) (contracts.KnowledgeTree, error) {
	return s.changesKnowledge(ctx, who, appID, contracts.EventCommandCreate, func(st *step) error {
		one, err := st.gap(appID, id)
		if err != nil {
			return err
		}
		if err := who.Need(contracts.FeatureKnowledge, contracts.LevelEdit, text(one.AssignedId) == who.Person.Id); err != nil {
			return err
		}
		if one.PageId != nil {
			return refuse(contracts.ErrorCodeWrongStep, "There is a page for it now.")
		}
		if one.MessageId != nil {
			asked, err := store.Get[contracts.Message](st, *one.MessageId)
			if err != nil {
				return err
			}
			if at := stepOf(asked); at != contracts.MessageStepFailed && at != contracts.MessageStepStopped && at != contracts.MessageStepDone {
				return refuse(contracts.ErrorCodeWrongStep, "An agent writes this page already.")
			}
		}
		in := contracts.Chat{PersonId: who.Person.Id, AppId: &appID, AboutAgent: new(true), LastAt: st.Now().UTC()}
		if err := st.save(&in); err != nil {
			return err
		}
		var b strings.Builder
		b.WriteString("Write the page “" + one.Title + "”.")
		seen := map[string]bool{}
		for _, search := range slices.Backward(one.Searches) {
			if seen[search.ItemId] || len(seen) == 5 {
				continue
			}
			seen[search.ItemId] = true
			number, title, err := st.seenItem(who, search.ItemKind, search.ItemId)
			if err != nil {
				return err
			}
			if number != "" {
				b.WriteString("\nAn agent looked for it while it worked on “" + title + "”.")
			}
		}
		asked := contracts.Message{ChatId: in.Id, PersonId: &who.Person.Id, Text: b.String(), Step: new(contracts.MessageStepWaiting), GapId: &one.Id}
		if err := st.save(&asked); err != nil {
			return err
		}
		one.MessageId = &asked.Id
		return st.save(&one)
	})
}

var firstHeading = regexp.MustCompile(`^#\s+[^\n]*\n+`)

// takePage keeps what an agent wrote. No agent reads it before a yes.
func (s *step) takePage(in contracts.Chat, asked *contracts.Message, words string) error {
	gap, err := s.gap(text(in.AppId), *asked.GapId)
	if err != nil {
		return err
	}
	words = strings.TrimSpace(firstHeading.ReplaceAllString(strings.TrimSpace(words)+"\n", ""))
	if words == "" {
		return s.setStep(asked, contracts.MessageStepFailed, "The agent found nothing to write about this. Somebody who knows it can write it.")
	}
	if gap.PageId == nil {
		page := contracts.Page{
			AppId: &gap.AppId, Folder: gap.Folder, Title: gap.Title, Text: words, OwnerId: *asked.PersonId, Version: 1,
			State: contracts.PageStateDraft, GapId: &gap.Id,
			Versions: []contracts.PageVersion{{Number: 1, At: s.Now().UTC(), Title: gap.Title, Text: words, Note: new("Written by an agent from the code")}},
		}
		if err := s.save(&page); err != nil {
			return err
		}
		page.State = contracts.PageStateInReview
		if err := s.save(&page); err != nil {
			return err
		}
		gap.PageId = &page.Id
		if err := s.save(&gap); err != nil {
			return err
		}
	}
	return s.setStep(asked, contracts.MessageStepDone, "")
}

// askedForPages tells people that somebody wants them to write a page.
func (s *Service) askedForPages(who access.Asker, add func(contracts.InboxNews) error) error {
	all, err := store.List[contracts.KnowledgeGap](s.Store, store.Of{})
	if err != nil {
		return err
	}
	gone, err := unused(s.Store)
	if err != nil {
		return err
	}
	for _, g := range all {
		if text(g.AssignedId) != who.Person.Id || text(g.AssignedById) == who.Person.Id || g.PageId != nil || isTrue(g.Dismissed) || gone[g.AppId] {
			continue
		}
		by, err := store.Get[contracts.Person](s.Store, text(g.AssignedById))
		if err != nil {
			return err
		}
		if err := add(contracts.InboxNews{
			Kind: contracts.InboxNewsKindPageAsked, At: *g.AssignedAt, By: &by.Name, AppId: &g.AppId,
			Item: contracts.InboxItem{Kind: contracts.ObjectKindKnowledgeGap, Id: g.Id, Title: g.Title, AppId: &g.AppId},
		}); err != nil {
			return err
		}
	}
	return nil
}

// What agents read.

type section struct{ heading, text string }

// sectionsOf are the parts of a page below each heading.
func sectionsOf(content string) []section {
	all, code := []section{{}}, false
	for line := range strings.Lines(content) {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			code = !code
		}
		if name := strings.TrimLeft(line, "#"); !code && name != line && strings.HasPrefix(name, " ") {
			all = append(all, section{heading: strings.TrimSpace(name)})
			continue
		}
		all[len(all)-1].text += line
	}
	return slices.DeleteFunc(all, func(one section) bool { return strings.TrimSpace(one.text) == "" })
}

// extracts are the sections of the pages that fit a task best. Nobody chose
// them, so it is only a few.
func (s *step) extracts(appID, about string) ([]contracts.KnowledgeExtract, []contracts.JobPage, error) {
	pages, err := s.pagesOf(appID)
	if err != nil {
		return nil, nil, err
	}
	type candidate struct {
		page  contracts.Page
		part  section
		state contracts.PageState
		fit   int
	}
	var found []candidate
	task := topicOf(about)
	for _, p := range pages {
		state := s.stateNow(p)
		if state != contracts.PageStateCurrent && state != contracts.PageStateOutOfDate {
			continue
		}
		title := common(task, topicOf(p.Title))
		for _, part := range sectionsOf(p.Text) {
			if fit := 3*title + 2*common(task, topicOf(part.heading)) + common(task, topicOf(part.text)); fit >= fits {
				found = append(found, candidate{p, part, state, fit})
			}
		}
	}
	slices.SortStableFunc(found, func(a, b candidate) int { return cmp.Compare(b.fit, a.fit) })
	extracts, used := []contracts.KnowledgeExtract{}, []contracts.JobPage{}
	for _, one := range found[:min(len(found), mostExtracts)] {
		title := one.page.Title
		if one.part.heading != "" {
			title += " › " + one.part.heading
		}
		source := "Knowledge, a page that a person accepted"
		if one.state == contracts.PageStateOutOfDate {
			source += ". It may be out of date, so check it against the code"
		}
		words := []rune(strings.TrimSpace(one.part.text))
		extracts = append(extracts, contracts.KnowledgeExtract{Title: title, Source: source, Text: string(words[:min(len(words), extractSigns)])})
		if !slices.ContainsFunc(used, func(p contracts.JobPage) bool { return p.Id == one.page.Id }) {
			used = append(used, contracts.JobPage{Id: one.page.Id, Version: one.page.Version})
		}
	}
	return extracts, used, nil
}

// withPages gives an agent the pages that fit its task, and keeps which.
func (s *step) withPages(m *contracts.JobMaterial, job *contracts.Job, app contracts.App, here bool) error {
	var about []string
	if m.Idea != nil {
		about = append(about, m.Idea.Title, text(m.Idea.Problem))
	}
	if m.Ticket != nil {
		about = append(about, m.Ticket.Title)
	}
	if m.Task != nil {
		about = append(about, text(m.Task.Title))
	}
	for _, check := range m.Checks {
		about = append(about, check.Text)
	}
	found, used, err := s.extracts(app.Id, strings.Join(about, "\n"))
	if err != nil {
		return err
	}
	if app.Map != nil {
		used = append(used, contracts.JobPage{Id: pageKey(app.Id, mapPage), Version: 1})
	}
	m.Knowledge = append(m.Knowledge, found...)
	if !here || slices.Equal(used, orNone(job.Pages)) {
		return nil
	}
	job.Pages = &used
	return s.save(job)
}

// usesOfPage is the work of the last days whose agent was given a page, the
// newest first. Each item and agent is named once.
func (s *step) usesOfPage(who access.Asker, appID, id string) ([]contracts.PageUse, error) {
	uses, key := []contracts.PageUse{}, pageKey(appID, id)
	jobs, err := store.List[contracts.Job](s, store.Of{})
	if err != nil {
		return nil, err
	}
	since := s.Now().Add(-gapsSince)
	for _, job := range slices.Backward(jobs) {
		if job.CreatedAt.Before(since) || !slices.ContainsFunc(orNone(job.Pages), func(p contracts.JobPage) bool { return p.Id == key }) {
			continue
		}
		run, err := store.Get[contracts.StageRun](s, job.StageRunId)
		if err != nil {
			return nil, err
		}
		agent, _ := s.agents.Work(agents.Job{Stage: run.Stage, Reader: job.Copy != nil && *job.Copy == copyReader})
		if slices.ContainsFunc(uses, func(u contracts.PageUse) bool { return u.ItemId == run.ItemId && u.Agent == agent }) {
			continue
		}
		number, title, err := s.seenItem(who, run.ItemKind, run.ItemId)
		if err != nil {
			return nil, err
		}
		if number != "" {
			uses = append(uses, contracts.PageUse{At: job.CreatedAt, Agent: agent, ItemKind: run.ItemKind, ItemId: run.ItemId, Number: number, Title: title})
		}
	}
	slices.SortStableFunc(uses, func(a, b contracts.PageUse) int { return b.At.Compare(a.At) })
	return uses, nil
}
