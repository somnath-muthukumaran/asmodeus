// Package access decides for each request whether the person may see or change
// what it is about. The app only hides; this decides.
package access

import (
	"errors"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	table "github.com/somnath-muthukumaran/asmodeus/packages/contracts/access"
)

// Asker is a person with what they may do at this moment.
type Asker struct {
	Person contracts.Person
	Alone  bool
	Rules  table.Rules
	r      store.Reader
	who    table.Who
}

// Of reads the person, the people and the table again, so that a change works
// at once.
func Of(r store.Reader, person contracts.Person, defaults contracts.AccessDefaults) (Asker, error) {
	a := Asker{Person: person, r: r}
	people, err := store.List[contracts.Person](r, store.Of{})
	if err != nil {
		return a, err
	}
	a.Alone = contracts.WorksAlone(people)
	all, err := store.List[contracts.Organisation](r, store.Of{})
	if err != nil {
		return a, err
	}
	var changes *contracts.AccessTable
	if len(all) > 0 {
		changes = all[0].Access
	}
	a.Rules = table.New(defaults, changes)
	a.who = table.Who{Roles: person.Roles, Alone: a.Alone}
	return a, nil
}

// Everything says that no question can be answered with no.
func (a Asker) Everything() bool {
	return a.Alone || slices.Contains(a.Person.Roles, contracts.RoleOwner)
}

// May asks about a feature. own says that the person owns what it is about.
func (a Asker) May(feature contracts.Feature, wanted contracts.Level, own bool) bool {
	return a.Rules.May(a.who, feature, wanted, own)
}

// Need is May with a reason that names who may.
func (a Asker) Need(feature contracts.Feature, wanted contracts.Level, own bool) error {
	if a.May(feature, wanted, own) {
		return nil
	}
	f, _ := a.Rules.Feature(feature)
	does := map[contracts.Level]string{
		contracts.LevelView: "Your role does not see “" + f.Name + "”.",
		contracts.LevelEdit: "Your role does not change this in “" + f.Name + "”.",
		contracts.LevelOn:   "Your role does not have “" + f.Name + "”.",
	}[wanted]
	return &contracts.Refusal{Code: contracts.ErrorCodeNotAllowed, Message: does + " " + names(a.Rules.RolesWith(feature, wanted)) + " may."}
}

var roleNames = map[contracts.Role]string{
	contracts.RoleOwner: "Owner", contracts.RoleAdmin: "Admin", contracts.RoleLead: "Lead", contracts.RoleProduct: "Product",
	contracts.RoleDesign: "Design", contracts.RoleDeveloper: "Developer", contracts.RoleQa: "QA",
}

func names(roles []contracts.Role) string {
	all := make([]string, len(roles))
	for i, role := range roles {
		all[i] = roleNames[role]
	}
	if len(all) == 1 {
		return all[0]
	}
	return strings.Join(all[:len(all)-1], ", ") + " and " + all[len(all)-1]
}

// early are the states of an idea before it is split into tickets.
var early = []contracts.IdeaState{
	contracts.IdeaStateDraft, contracts.IdeaStateNew, contracts.IdeaStateDiscovery, contracts.IdeaStateRequirements,
	contracts.IdeaStateScreenMap, contracts.IdeaStateScreens, contracts.IdeaStateSplit,
}

// SeeIdea asks for one idea. People always see their own, and nobody sees a
// draft of somebody else.
func (a Asker) SeeIdea(idea contracts.Idea) error {
	if idea.Removed != nil && *idea.Removed {
		return store.ErrNotFound
	}
	if err := a.Need(contracts.FeatureIdeas, contracts.LevelView, false); err != nil || idea.OwnerId == a.Person.Id {
		return err
	}
	if idea.State == contracts.IdeaStateDraft {
		return store.ErrNotFound
	}
	before, err := a.beforeTickets(idea)
	if err != nil || !before {
		return err
	}
	return a.Need(contracts.FeatureEarly, contracts.LevelView, false)
}

// beforeTickets says whether an idea has not come as far as its tickets, also
// one that ended before that.
func (a Asker) beforeTickets(idea contracts.Idea) (bool, error) {
	switch idea.State {
	case contracts.IdeaStateDeclined:
		return true, nil
	case contracts.IdeaStateCancelled, contracts.IdeaStateArchived, contracts.IdeaStateDone:
		runs, err := store.List[contracts.StageRun](a.r, store.Of{Kind: string(contracts.ItemKindIdea), ID: idea.Id})
		return !slices.ContainsFunc(runs, func(run contracts.StageRun) bool {
			return run.Stage == contracts.StageKeySlicing && run.State == contracts.StageRunStateDone
		}), err
	}
	return slices.Contains(early, idea.State), nil
}

// MayOwn asks whether another person can be the owner of something. Their role
// has to let them change it, not only read it.
func (a Asker) MayOwn(feature contracts.Feature, id string) error {
	person, err := store.Get[contracts.Person](a.r, id)
	if errors.Is(err, store.ErrNotFound) {
		// Refused right after this, together with people who have left.
		return nil
	}
	if err != nil || a.Rules.May(table.Who{Roles: person.Roles, Alone: a.Alone}, feature, contracts.LevelEdit, false) {
		return err
	}
	return &contracts.Refusal{Code: contracts.ErrorCodeInvalid, Message: person.Name + " cannot own this. " +
		names(a.Rules.RolesWith(feature, contracts.LevelEdit)) + " may."}
}

func (a Asker) owns(id string) bool { return id != "" && id == a.Person.Id }

// See asks whether the person may read an object.
func (a Asker) See(kind contracts.ObjectKind, id string) error {
	return a.ask(kind, id, contracts.LevelView)
}

// Change asks whether the person may change an object: their own with View, that
// of others with Edit.
func (a Asker) Change(kind contracts.ObjectKind, id string) error {
	return a.ask(kind, id, contracts.LevelEdit)
}

func (a Asker) ask(kind contracts.ObjectKind, id string, wanted contracts.Level) error {
	view := contracts.LevelView
	switch kind {
	case contracts.ObjectKindChat:
		chat, err := store.Get[contracts.Chat](a.r, id)
		if err == nil && chat.TicketId != nil && wanted == view {
			return a.ask(contracts.ObjectKindTicket, *chat.TicketId, view)
		}
		if err == nil && chat.IdeaId != nil && wanted == view {
			return a.ask(contracts.ObjectKindIdea, *chat.IdeaId, view)
		}
		if err == nil && !a.owns(chat.PersonId) && !(wanted == view && chat.Shared != nil && *chat.Shared) {
			// The same answer as for a chat that does not exist: that there is one
			// is private too.
			err = store.ErrNotFound
		}
		return err
	case contracts.ObjectKindMessage:
		message, err := store.Get[contracts.Message](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKindChat, message.ChatId, wanted)
	case contracts.ObjectKindIdea:
		idea, err := store.Get[contracts.Idea](a.r, id)
		if err == nil {
			err = a.SeeIdea(idea)
		}
		if err != nil {
			return err
		}
		return a.Need(contracts.FeatureIdeas, wanted, a.owns(idea.OwnerId))
	case contracts.ObjectKindTicket:
		ticket, err := store.Get[contracts.Ticket](a.r, id)
		if err != nil {
			return err
		}
		return a.Need(contracts.FeatureTickets, wanted, a.owns(ticket.OwnerId))
	case contracts.ObjectKindRelease:
		release, err := store.Get[contracts.Release](a.r, id)
		if err != nil {
			return err
		}
		return a.Need(contracts.FeatureReleases, wanted, a.owns(release.OwnerId))
	case contracts.ObjectKindTask:
		task, err := store.Get[contracts.Task](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKindTicket, task.TicketId, wanted)
	case contracts.ObjectKindCheck:
		check, err := store.Get[contracts.Check](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKindTicket, check.TicketId, wanted)
	case contracts.ObjectKindStageRun:
		run, err := store.Get[contracts.StageRun](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKind(run.ItemKind), run.ItemId, wanted)
	case contracts.ObjectKindJob:
		job, err := store.Get[contracts.Job](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKindStageRun, job.StageRunId, wanted)
	case contracts.ObjectKindDocument:
		document, err := store.Get[contracts.Document](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKind(document.ItemKind), document.ItemId, wanted)
	case contracts.ObjectKindDocumentComment:
		comment, err := store.Get[contracts.DocumentComment](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKindDocument, comment.DocumentId, wanted)
	case contracts.ObjectKindSuggestion:
		suggestion, err := store.Get[contracts.Suggestion](a.r, id)
		if err != nil {
			return err
		}
		return a.ask(contracts.ObjectKindDocument, suggestion.DocumentId, wanted)
	case contracts.ObjectKindAttachment:
		attached, err := store.Get[contracts.Attachment](a.r, id)
		if err != nil {
			return err
		}
		return a.Attached(attached.ItemKind, attached.ItemId, wanted)
	case contracts.ObjectKindDecision:
		card, err := store.Get[contracts.Decision](a.r, id)
		if err != nil {
			return err
		}
		if wanted == view {
			return a.SeeCard(card)
		}
	}
	if wanted != view {
		return a.refused()
	}
	switch kind {
	case contracts.ObjectKindOrganisation, contracts.ObjectKindPerson, contracts.ObjectKindApp, contracts.ObjectKindRepository,
		contracts.ObjectKindAgreement:
		// Names that every page needs.
		return nil
	case contracts.ObjectKindCostLine:
		return a.Need(contracts.FeatureCosts, view, false)
	case contracts.ObjectKindScreen, contracts.ObjectKindScreenComment, contracts.ObjectKindDrawing:
		return a.Need(contracts.FeatureDesigns, view, false)
	case contracts.ObjectKindPage, contracts.ObjectKindPageComment, contracts.ObjectKindKnowledgeFolder, contracts.ObjectKindKnowledgeGap:
		return a.Need(contracts.FeatureKnowledge, view, false)
	case contracts.ObjectKindSkill:
		return a.Need(contracts.FeatureSkills, view, false)
	case contracts.ObjectKindAgent:
		return a.Need(contracts.FeatureInstr, view, false)
	}
	return a.refused()
}

// Attached asks for what is attached to an item: whoever may read or change the
// item may do so with it. What a person kept for later is for them alone.
func (a Asker) Attached(kind contracts.AttachedTo, id string, wanted contracts.Level) error {
	if kind != contracts.AttachedToPerson {
		return a.ask(contracts.ObjectKind(kind), id, wanted)
	}
	if id == a.Person.Id {
		return nil
	}
	return &contracts.Refusal{Code: contracts.ErrorCodeNotAllowed, Message: "This belongs to somebody else."}
}

// refused is the answer where no rule says yes.
func (a Asker) refused() error {
	if a.Everything() {
		return nil
	}
	return &contracts.Refusal{Code: contracts.ErrorCodeNotAllowed, Message: "Your role may not do this."}
}

// SeeCard lets everybody read a card who may read its item, or who may decide.
func (a Asker) SeeCard(card contracts.Decision) error {
	if slices.ContainsFunc(card.MayDecide, func(r contracts.Role) bool { return slices.Contains(a.Person.Roles, r) }) {
		return nil
	}
	if card.ItemKind == contracts.ObjectKindPerson && !a.owns(card.ItemId) {
		// What somebody asked for is between them and those who decide.
		return store.ErrNotFound
	}
	return a.See(card.ItemKind, card.ItemId)
}

// Steer asks for the agent of a job: that of the own item with View.
func (a Asker) Steer(kind contracts.ObjectKind, id string) error {
	if err := a.See(kind, id); err != nil {
		return err
	}
	own, err := a.ownsItem(kind, id)
	if err != nil {
		return err
	}
	return a.Need(contracts.FeatureRunning, contracts.LevelEdit, own)
}

func (a Asker) ownsItem(kind contracts.ObjectKind, id string) (bool, error) {
	switch kind {
	case contracts.ObjectKindIdea:
		idea, err := store.Get[contracts.Idea](a.r, id)
		return a.owns(idea.OwnerId), err
	case contracts.ObjectKindTicket:
		ticket, err := store.Get[contracts.Ticket](a.r, id)
		return a.owns(ticket.OwnerId), err
	case contracts.ObjectKindTask:
		task, err := store.Get[contracts.Task](a.r, id)
		if err != nil {
			return false, err
		}
		return a.ownsItem(contracts.ObjectKindTicket, task.TicketId)
	case contracts.ObjectKindJob:
		job, err := store.Get[contracts.Job](a.r, id)
		if err != nil {
			return false, err
		}
		run, err := store.Get[contracts.StageRun](a.r, job.StageRunId)
		if err != nil {
			return false, err
		}
		return a.ownsItem(contracts.ObjectKind(run.ItemKind), run.ItemId)
	}
	return false, nil
}

// Refused says that an error is a no of the table, and nothing that broke.
func Refused(err error) bool {
	var refusal *contracts.Refusal
	return errors.As(err, &refusal) && refusal.Code == contracts.ErrorCodeNotAllowed
}

// Visible leaves out what the person may not see.
func Visible[T any](list []T, see func(T) error) ([]T, error) {
	kept := make([]T, 0, len(list))
	for _, one := range list {
		switch err := see(one); {
		case err == nil:
			kept = append(kept, one)
		case !Refused(err) && !errors.Is(err, store.ErrNotFound):
			return nil, err
		}
	}
	return kept, nil
}

// Events leaves out those about objects that the person may not see.
func (a Asker) Events(events []contracts.Event) ([]contracts.Event, error) {
	everything := a.Everything()
	type object struct {
		kind contracts.ObjectKind
		id   string
	}
	known := map[object]error{}
	// The activity shows these, without the amounts that somebody may not see.
	for i := range events {
		events[i].Settings = nil
	}
	return Visible(events, func(e contracts.Event) error {
		// Chats and what is attached to them are private, also for an Owner.
		if everything && e.Object != contracts.ObjectKindChat && e.Object != contracts.ObjectKindMessage && e.Object != contracts.ObjectKindAttachment {
			return nil
		}
		key := object{e.Object, e.Id}
		err, asked := known[key]
		if !asked {
			err = a.See(e.Object, e.Id)
			known[key] = err
		}
		return err
	})
}
