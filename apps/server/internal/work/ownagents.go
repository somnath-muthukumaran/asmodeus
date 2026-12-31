package work

import (
	"context"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	mostInstructions = 20000
	mostWhen         = 500
	mostAgentName    = 60
)

// plannedAgents are those that work after a plan.
var plannedAgents = []contracts.AgentKey{contracts.AgentKeyBuilder, contracts.AgentKeyTester, contracts.AgentKeyReviewer}

// agents are the own agents that were chosen for an item.
func (it item) agents() *[]string {
	if it.ticket != nil {
		return it.ticket.Agents
	}
	if it.idea != nil {
		return it.idea.Agents
	}
	return nil
}

func getsWork(agent contracts.Agent) bool {
	return agent.CopyOf != nil && agent.State == contracts.AgentStateInUse
}

// agentFor is who does the work of one of the six: an own agent that was chosen
// and still gets work, or the one that is built in when the app changed it.
func agentFor(team []contracts.Agent, chosen *[]string, kind contracts.AgentKey) *contracts.Agent {
	for _, key := range orNone(chosen) {
		if i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.Key == key && getsWork(a) && *a.CopyOf == kind }); i >= 0 {
			return &team[i]
		}
	}
	if i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.CopyOf == nil && a.Key == string(kind) }); i >= 0 {
		return &team[i]
	}
	return nil
}

func (s *Service) sizesWith(team []contracts.Agent, chosen *[]string) map[contracts.AgentKey]contracts.AgentSize {
	sizes := sizesIn(team)
	for _, base := range s.agents.Agents() {
		if one := agentFor(team, chosen, base.Key); one != nil && one.CopyOf != nil {
			sizes[base.Key] = base.Size
			if one.Setup.Size != nil {
				sizes[base.Key] = *one.Setup.Size
			}
		}
	}
	return sizes
}

// toChoose lists the own agents that get work, or nothing when there are none.
func toChoose(team []contracts.Agent, kinds ...contracts.AgentKey) *[]contracts.AgentToChoose {
	var all []contracts.AgentToChoose
	for _, a := range team {
		if getsWork(a) && (len(kinds) == 0 || slices.Contains(kinds, *a.CopyOf)) {
			all = append(all, contracts.AgentToChoose{Key: a.Key, Name: a.Name, CopyOf: *a.CopyOf, When: text(a.When)})
		}
	}
	if all == nil {
		return nil
	}
	return &all
}

// chosenAgents keeps those that exist and get work, one for each of the six. A
// name that a model made up is left out.
func (s *step) chosenAgents(appID string, named *[]string) (*[]string, error) {
	if len(orNone(named)) == 0 {
		return nil, nil
	}
	team, err := s.teamOf(appID)
	if err != nil {
		return nil, err
	}
	var kept []string
	for _, base := range s.agents.Agents() {
		if one := agentFor(team, named, base.Key); one != nil && one.CopyOf != nil {
			kept = append(kept, one.Key)
		}
	}
	if kept == nil {
		return nil, nil
	}
	return &kept, nil
}

// planAgents takes the agents that the plan of a ticket names. They go before
// those that were chosen when the wish was read.
func (s *step) planAgents(ticket *contracts.Ticket, named *[]string) error {
	if len(orNone(named)) == 0 {
		return nil
	}
	team, err := s.teamOf(ticket.AppId)
	if err != nil {
		return err
	}
	planned := []string{}
	for _, key := range *named {
		if slices.ContainsFunc(orNone(toChoose(team, plannedAgents...)), func(a contracts.AgentToChoose) bool { return a.Key == key }) {
			planned = append(planned, key)
		}
	}
	all := append(planned, orNone(ticket.Agents)...)
	chosen, err := s.chosenAgents(ticket.AppId, &all)
	if err != nil || reflect.DeepEqual(chosen, ticket.Agents) {
		return err
	}
	ticket.Agents = chosen
	return s.save(ticket)
}

// seesDraft is for its maker, and once they asked also for whoever could add it.
func seesDraft(who access.Asker, agent contracts.Agent) bool {
	return text(agent.ById) == who.Person.Id || agent.AskedAt != nil && who.May(contracts.FeatureInstr, contracts.LevelEdit, false)
}

// changeWords sets the instructions of an agent, and what it is meant for.
func (s *step) changeWords(agent *contracts.Agent, base contracts.AgentDefault, change contracts.TeamAgentChange) error {
	if n := change.Restored; n != nil {
		// The text of that version comes back with it.
		agent.Instructions = ""
		if i := slices.IndexFunc(agent.Versions, func(v contracts.AgentVersion) bool { return v.Number == *n }); i >= 0 {
			agent.Instructions = text(agent.Versions[i].Instructions)
		}
	} else if change.Instructions != nil {
		words := strings.TrimSpace(*change.Instructions)
		if utf8.RuneCountInString(words) > mostInstructions {
			return invalid("These instructions are too long. Put knowledge about the app into Knowledge.")
		}
		if cover(words) != words {
			return invalid("There is a key or a password in these instructions. Take it out.")
		}
		if words == strings.TrimSpace(s.agents.Text(base.Key)) {
			words = ""
		}
		agent.Instructions = words
	}
	if change.Note != nil && utf8.RuneCountInString(*change.Note) > 300 {
		return invalid("Say in one sentence what changed and why.")
	}
	if change.When != nil {
		if agent.CopyOf == nil {
			return invalid("Work goes to the six agents by its stage.")
		}
		when, err := meantFor(*change.When)
		if err != nil {
			return err
		}
		agent.When = &when
	}
	return nil
}

func meantFor(words string) (string, error) {
	words = cover(strings.Join(strings.Fields(words), " "))
	if words == "" || utf8.RuneCountInString(words) > mostWhen {
		return "", invalid("Say in one or two sentences when Asmodeus should use it.")
	}
	return words, nil
}

// MakeAgent makes a draft. It gets no work, and only its maker sees it.
func (s *Service) MakeAgent(ctx context.Context, who access.Asker, appID string, body contracts.NewAgent) (one contracts.TeamAgent, err error) {
	err = s.do(ctx, who.Person, contracts.EventCommandCreate, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		name := strings.Join(strings.Fields(body.Name), " ")
		if name == "" || utf8.RuneCountInString(name) > mostAgentName || cover(name) != name {
			return invalid("Give the agent a short name.")
		}
		when, err := meantFor(body.When)
		if err != nil {
			return err
		}
		if !body.CopyOf.Valid() {
			return invalid("Choose which agent it is a copy of.")
		}
		if err := st.nameIsFree(who, appID, name, ""); err != nil {
			return err
		}
		// Also those that were thrown away keep their key.
		all, err := store.List[contracts.Agent](st, store.Of{Kind: string(contracts.ObjectKindApp), ID: appID})
		if err != nil {
			return err
		}
		agent := contracts.Agent{
			AppId: appID, Key: keyFor(name, all), Name: name, CopyOf: &body.CopyOf, When: &when, ById: &who.Person.Id,
			State: contracts.AgentStateDraft, Versions: []contracts.AgentVersion{},
		}
		if err := st.save(&agent); err != nil {
			return err
		}
		one = s.shown(func(f contracts.Feature) bool { return who.May(f, contracts.LevelView, false) }, agent)
		return nil
	})
	return one, err
}

// keyFor is the name in letters that also fit into an address. It never
// becomes one of the six.
func keyFor(name string, all []contracts.Agent) string {
	plain := strings.Trim(strings.Map(func(r rune) rune {
		if r = unicode.ToLower(r); r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			return r
		}
		return '-'
	}, name), "-")
	key := "own"
	if words := strings.FieldsFunc(plain, func(r rune) bool { return r == '-' }); len(words) > 0 {
		key += "-" + strings.Join(words, "-")
	}
	next := key
	for n := 2; slices.ContainsFunc(all, func(a contracts.Agent) bool { return a.Key == next }); n++ {
		next = key + "-" + strconv.Itoa(n)
	}
	return next
}

// nameIsFree says nothing about the drafts of others.
func (s *step) nameIsFree(who access.Asker, appID, name, but string) error {
	team, err := s.teamOf(appID)
	if err != nil {
		return err
	}
	taken := strings.EqualFold(name, s.defaults.Agents.BuiltIn.Name)
	for _, base := range s.agents.Agents() {
		taken = taken || strings.EqualFold(name, base.Name)
	}
	for _, a := range team {
		taken = taken || a.CopyOf != nil && a.Key != but && strings.EqualFold(name, a.Name) &&
			(a.State != contracts.AgentStateDraft || but == "" && seesDraft(who, a))
	}
	if taken {
		return refuse(contracts.ErrorCodeWrongStep, "There is already an agent with the name "+name+". Choose another name.")
	}
	return nil
}

// draftOf reads a draft that the person may see.
func (s *step) draftOf(who access.Asker, appID, key string) (contracts.Agent, error) {
	team, err := s.teamOf(appID)
	if err != nil {
		return contracts.Agent{}, err
	}
	i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.CopyOf != nil && a.Key == key })
	if i < 0 || team[i].State == contracts.AgentStateDraft && !seesDraft(who, team[i]) {
		return contracts.Agent{}, store.ErrNotFound
	}
	if team[i].State != contracts.AgentStateDraft {
		return team[i], refuse(contracts.ErrorCodeWrongStep, team[i].Name+" was added already.")
	}
	return team[i], nil
}

// AddAgent adds a draft, so that work can go to it. Whoever may not do that asks
// for it.
func (s *Service) AddAgent(ctx context.Context, who access.Asker, appID, key string, body contracts.DraftAgent) (now contracts.AiTeam, err error) {
	err = s.do(ctx, who.Person, contracts.EventCommandChange, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		agent, err := st.draftOf(who, appID, key)
		if err != nil {
			return err
		}
		if agent.Revision != body.Revision {
			return changedMeanwhile()
		}
		if err := st.nameIsFree(who, appID, agent.Name, agent.Key); err != nil {
			return err
		}
		if err := st.mayAdd(who, app, agent); access.Refused(err) {
			if text(agent.ById) != who.Person.Id {
				return err
			}
			agent.AskedAt = new(st.Now().UTC())
			return st.save(&agent)
		} else if err != nil {
			return err
		}
		agent.State, agent.AskedAt = contracts.AgentStateInUse, nil
		st.addVersion(&agent, nil, nil)
		return st.save(&agent)
	})
	if err != nil {
		return now, err
	}
	return s.AiTeam(who, appID)
}

// mayAdd asks for the right to change instructions, and for that of each other
// part in which the agent differs from the one it is a copy of.
func (s *step) mayAdd(who access.Asker, app contracts.App, agent contracts.Agent) error {
	if err := who.Need(contracts.FeatureInstr, contracts.LevelEdit, false); err != nil {
		return err
	}
	before := s.agentParts(contracts.Agent{Key: string(*agent.CopyOf)})
	for i, part := range s.agentParts(agent) {
		if reflect.DeepEqual(part.value, before[i].value) {
			continue
		}
		if err := s.mayDiffer(who, app, before[i], part); err != nil {
			return err
		}
	}
	return nil
}

// ThrowAgentAway removes a draft of the person.
func (s *Service) ThrowAgentAway(ctx context.Context, who access.Asker, appID, key string) (now contracts.AiTeam, err error) {
	err = s.do(ctx, who.Person, contracts.EventCommandChange, func(st *step) error {
		agent, err := st.draftOf(who, appID, key)
		if err != nil {
			return err
		}
		if text(agent.ById) != who.Person.Id {
			return refuse(contracts.ErrorCodeNotAllowed, "Only its maker throws a draft away.")
		}
		agent.Removed = new(true)
		return st.save(&agent)
	})
	if err != nil {
		return now, err
	}
	return s.AiTeam(who, appID)
}

// AskAboutInstructions leaves a message for the agents of the person, in a chat
// of its own. The answer is a text, and nothing is saved.
func (s *Service) AskAboutInstructions(ctx context.Context, who access.Asker, appID string, body contracts.AboutInstructions) (one contracts.Message, err error) {
	err = s.do(ctx, who.Person, contracts.EventCommandCreate, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		team, err := st.teamOf(appID)
		if err != nil {
			return err
		}
		agent := contracts.Agent{Key: body.Key}
		if i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.Key == body.Key }); i >= 0 {
			agent = team[i]
		}
		if _, ok := s.builtIn(agent); !ok || agent.State == contracts.AgentStateDraft && !seesDraft(who, agent) {
			return store.ErrNotFound
		}
		// Their own draft is theirs to work on. It costs money like any question.
		if !(agent.State == contracts.AgentStateDraft && text(agent.ById) == who.Person.Id) {
			if err := who.Need(contracts.FeatureInstr, contracts.LevelEdit, false); err != nil {
				return err
			}
		}
		body.Skill = nil
		one, err = st.askAbout(who, appID, body)
		return err
	})
	return one, err
}

// askAbout opens a chat that no list shows, with one message in it.
func (s *step) askAbout(who access.Asker, appID string, body contracts.AboutInstructions) (one contracts.Message, err error) {
	body.Instructions, body.Text = cover(strings.TrimSpace(body.Instructions)), cover(strings.TrimSpace(body.Text))
	if body.Instructions == "" || utf8.RuneCountInString(body.Instructions) > mostInstructions {
		return one, invalid("This text is empty or too long.")
	}
	if body.Text == "" || utf8.RuneCountInString(body.Text) > 2000 {
		return one, invalid("Say in a few sentences what you want.")
	}
	in := contracts.Chat{PersonId: who.Person.Id, AppId: &appID, AboutAgent: new(true), LastAt: s.Now().UTC()}
	if err := s.save(&in); err != nil {
		return one, err
	}
	one = contracts.Message{
		ChatId: in.Id, PersonId: &who.Person.Id, Text: body.Text, Step: new(contracts.MessageStepWaiting), AboutInstructions: &body,
	}
	return one, s.save(&one)
}

// askedForAgents tells those who could add an agent that somebody made one.
func (s *Service) askedForAgents(who access.Asker, inbox *contracts.Inbox) error {
	if !who.May(contracts.FeatureInstr, contracts.LevelEdit, false) {
		return nil
	}
	all, err := store.List[contracts.Agent](s.Store, store.Of{})
	if err != nil {
		return err
	}
	gone, err := unused(s.Store)
	if err != nil {
		return err
	}
	for _, agent := range all {
		if agent.State != contracts.AgentStateDraft || agent.AskedAt == nil || isTrue(agent.Removed) ||
			text(agent.ById) == who.Person.Id || gone[agent.AppId] {
			continue
		}
		by, err := store.Get[contracts.Person](s.Store, text(agent.ById))
		if err != nil {
			return err
		}
		inbox.News = append(inbox.News, contracts.InboxNews{
			Kind: contracts.InboxNewsKindAgentAsked, At: *agent.AskedAt, By: &by.Name, AppId: &agent.AppId,
			Item: contracts.InboxItem{Kind: contracts.ObjectKindAgent, Id: agent.Key, Title: agent.Name, OwnerId: &who.Person.Id},
		})
	}
	return nil
}
