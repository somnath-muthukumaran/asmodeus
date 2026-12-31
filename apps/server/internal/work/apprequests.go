package work

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// usualRule is who takes a kind of decision when no app says otherwise.
func (s *Service) usualRule(kind contracts.DecisionKind) contracts.RoleRule {
	i := slices.IndexFunc(s.defaults.Decisions.Decisions, func(d contracts.DecisionDefault) bool { return d.Key == kind })
	d := s.defaults.Decisions.Decisions[i]
	return contracts.RoleRule{Roles: d.Roles, Rule: d.Rule}
}

// RequestApp asks those who make apps for a new one.
func (s *Service) RequestApp(ctx context.Context, who access.Asker, body contracts.AppRequest) (card contracts.Decision, err error) {
	person := who.Person
	wish := strings.TrimSpace(body.Text)
	if wish == "" || len([]rune(wish)) > 2000 {
		return card, invalid("Say which app you need, and what for.")
	}
	if err := who.Need(contracts.FeatureApps, contracts.LevelOn, false); err == nil {
		return card, refuse(contracts.ErrorCodeWrongStep, "You can make the app yourself.")
	} else if !access.Refused(err) {
		return card, err
	}
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
		cards, err := store.List[contracts.Decision](st, store.Of{Kind: string(contracts.ObjectKindPerson), ID: person.Id})
		if err != nil {
			return err
		}
		if slices.ContainsFunc(cards, func(c contracts.Decision) bool { return c.Kind == contracts.DecisionKindApp && isOpen(c) }) {
			return refuse(contracts.ErrorCodeWrongStep, "Your last request still waits for an answer.")
		}
		card, err = st.writeCard(contracts.Decision{
			Kind: contracts.DecisionKindApp, ItemKind: contracts.ObjectKindPerson, ItemId: person.Id, Reason: cover(wish),
		}, s.usualRule(contracts.DecisionKindApp), cardText{
			question: person.Name + " asks for a new app. Will there be one?",
			afterYes: person.Name + " gets an update. Then add the app.",
			afterNo:  person.Name + " gets your reason.",
		})
		return err
	})
	return card, err
}

// askedForApps adds what became of the apps that this person asked for.
func (s *Service) askedForApps(personID string, since time.Time, inbox *contracts.Inbox) error {
	cards, err := store.List[contracts.Decision](s.Store, store.Of{Kind: string(contracts.ObjectKindPerson), ID: personID})
	if err != nil {
		return err
	}
	for _, card := range cards {
		answered := card.State == contracts.DecisionStateDone || card.State == contracts.DecisionStateSentBack
		if card.Kind != contracts.DecisionKindApp || !answered || card.EffectiveAt == nil ||
			card.EffectiveAt.After(s.Now()) || card.EffectiveAt.Before(since) {
			continue
		}
		news := contracts.InboxNews{
			Kind: contracts.InboxNewsKindAppAgreed, At: *card.EffectiveAt,
			Item: contracts.InboxItem{Kind: contracts.ObjectKindPerson, Id: card.Id, Title: "New app", OwnerId: &personID},
		}
		if len(card.Signatures) > 0 {
			by, err := store.Get[contracts.Person](s.Store, card.Signatures[len(card.Signatures)-1].PersonId)
			if err != nil && !notFound(err) {
				return err
			}
			news.By = optionalText(by.Name)
		}
		if card.State == contracts.DecisionStateSentBack {
			news.Kind = contracts.InboxNewsKindAppDeclined
			news.Why = optionalText(lastNote(card))
		}
		inbox.News = append(inbox.News, news)
	}
	return nil
}

// checkTeam looks at the people of a new app. One of them can sign the plan and
// its price, or no work would ever begin.
func (s *step) checkTeam(ids []string) ([]string, error) {
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return nil, err
	}
	signs := append([]contracts.Role{contracts.RoleOwner}, s.usualRule(contracts.DecisionKindPlanPrice).Roles...)
	all, can := []string{}, false
	for _, id := range ids {
		i := slices.IndexFunc(people, func(p contracts.Person) bool { return p.Id == id && p.Status != contracts.PersonStatusDeactivated })
		if i < 0 || slices.Contains(all, id) {
			return nil, invalid("Choose people who are here, each once.")
		}
		all = append(all, id)
		can = can || slices.ContainsFunc(people[i].Roles, func(r contracts.Role) bool { return slices.Contains(signs, r) })
	}
	who, err := s.asker()
	if err != nil {
		return nil, err
	}
	if !can && !who.Alone {
		return nil, invalid("Add somebody who can sign Plan and price, or the Owner.")
	}
	return all, nil
}
