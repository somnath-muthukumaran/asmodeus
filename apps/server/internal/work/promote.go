package work

import (
	"context"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	nothingToPromoteText = "Only finished work that stays on its own branch can become a product."
	promotedText         = "This is becoming a product already, with {number}."
	notMainText          = "With this strategy nothing gets into main. Choose another one."
	partsText            = "Say of each ticket in “fromPrototype” whether its part of the prototype is kept, changed or built again, and in “range” what it will cost."
)

// Promote makes a new idea of a prototype. The prototype stays as it is, on its
// own branch, and every part of it goes the whole way of the strategy.
func (s *Service) Promote(ctx context.Context, person contracts.Person, cmd contracts.PromoteCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNamePromote, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, cmd.ItemKind, cmd.ItemId)
		if err != nil {
			return none, err
		}
		if it.ticket != nil && it.ticket.IdeaId != nil {
			// The tickets of an idea were tried as one thing.
			if it, err = load(st, contracts.ItemKindIdea, *it.ticket.IdeaId); err != nil {
				return none, err
			}
		}
		_, strategy, err := st.strategyNamed(cmd.Strategy)
		if err != nil {
			return none, invalid("This strategy does not exist.")
		}
		if strategy.Lands != contracts.LandsMain {
			return none, invalid(notMainText)
		}
		tickets, err := st.prototypeOf(it)
		if err != nil {
			return none, err
		}
		promotes := contracts.Promotes{Strategy: cmd.Strategy, TicketIds: []string{}, Code: []contracts.RepositoryCommit{}}
		for _, t := range tickets {
			promotes.TicketIds = append(promotes.TicketIds, t.Id)
			promotes.Code = append(promotes.Code, commitsOf(t)...)
		}
		if err := st.notPromoted(promotes.TicketIds); err != nil {
			return none, err
		}
		n, err := st.NextNumber("idea")
		if err != nil {
			return none, err
		}
		number, err := contracts.NewIdeaNumber(n)
		if err != nil {
			return none, err
		}
		idea := contracts.Idea{
			Number: number, OwnerId: person.Id, Title: it.title(), Promotes: &promotes,
			WantedByIds: []string{}, Flags: []contracts.Flag{}, State: contracts.IdeaStateDraft,
		}
		if idea.AppId, err = it.appID(st); err != nil {
			return none, err
		}
		if it.idea != nil {
			promotes.IdeaId = &it.idea.Id
			idea.Problem, idea.WhoFor, idea.Goal = it.idea.Problem, it.idea.WhoFor, it.idea.Goal
		}
		said, err := st.saidAbout(it, tickets)
		if err != nil {
			return none, err
		}
		if err := st.save(&idea); err != nil {
			return none, err
		}
		if _, err := st.writeDocument(contracts.ItemKindIdea, idea.Id,
			contracts.HandedDocument{Type: contracts.DocumentTypeNote, Content: said}); err != nil {
			return none, err
		}
		if _, err := st.begin(item{kind: contracts.ItemKindIdea, idea: &idea}); err != nil {
			return none, err
		}
		if idea, err = store.Get[contracts.Idea](st, idea.Id); err != nil {
			return none, err
		}
		return done(contracts.ObjectKindIdea, idea.Id, idea.Revision, contracts.EffectDone), nil
	})
}

// prototypeOf are the finished tickets of an item whose code stays out of main.
func (s *step) prototypeOf(it item) ([]contracts.Ticket, error) {
	var tickets []contracts.Ticket
	switch {
	case it.ticket != nil:
		tickets = []contracts.Ticket{*it.ticket}
	case it.idea != nil:
		all, err := ticketsOf(s, it.idea.Id)
		if err != nil {
			return nil, err
		}
		tickets = slices.DeleteFunc(all, func(t contracts.Ticket) bool { return t.State == contracts.TicketStateCancelled })
	}
	code := 0
	for _, t := range tickets {
		runs, err := runsOf(s, contracts.ItemKindTicket, t.Id)
		if err != nil {
			return nil, err
		}
		// Finished is not enough: with another strategy that means in main.
		if t.State != contracts.TicketStateReadyToRelease || len(runs) == 0 || runs[0].Strategy.Lands == contracts.LandsMain {
			return nil, refuse(contracts.ErrorCodeWrongStep, nothingToPromoteText)
		}
		code += len(commitsOf(t))
	}
	if code == 0 {
		return nil, refuse(contracts.ErrorCodeWrongStep, nothingToPromoteText)
	}
	return tickets, nil
}

// notPromoted refuses what another idea makes a product of already.
func (s *step) notPromoted(ticketIDs []string) error {
	ideas, err := store.List[contracts.Idea](s, store.Of{})
	if err != nil {
		return err
	}
	for _, other := range ideas {
		if other.Promotes != nil && other.State != contracts.IdeaStateCancelled && other.State != contracts.IdeaStateDeclined &&
			!isTrue(other.Removed) && overlap(other.Promotes.TicketIds, ticketIDs) {
			return refuse(contracts.ErrorCodeWrongStep, strings.Replace(promotedText, "{number}", other.Number, 1))
		}
	}
	return nil
}

// saidAbout is all that people said about a prototype: what they wanted, what
// they answered, and what they asked for after they had tried it.
func (s *step) saidAbout(it item, tickets []contracts.Ticket) (string, error) {
	items := []item{it}
	if it.idea != nil {
		for _, t := range tickets {
			items = append(items, item{kind: contracts.ItemKindTicket, ticket: &t})
		}
	}
	var wanted, answers, asked []string
	for _, one := range items {
		documents, err := store.List[contracts.Document](s, of(one.kind, one.id()))
		if err != nil {
			return "", err
		}
		for _, d := range documents {
			if d.Type == contracts.DocumentTypeNote && text(d.Content) != "" {
				wanted = append(wanted, *d.Content)
			}
		}
		var heard contracts.JobMaterial
		if err := s.answered(&heard, one); err != nil {
			return "", err
		}
		for _, a := range heard.Answers {
			answers = append(answers, "- "+a.Question+" — "+a.Answer)
		}
		if one.ticket == nil {
			continue
		}
		changes, err := s.asked(one, nil)
		if err != nil {
			return "", err
		}
		for _, c := range changes {
			asked = append(asked, "- "+c.Text)
		}
	}
	if len(wanted) == 0 {
		wanted = []string{it.title()}
	}
	all := "## What was wanted\n\n" + strings.Join(wanted, "\n\n")
	if len(answers) > 0 {
		all += "\n\n## What people answered\n\n" + strings.Join(answers, "\n")
	}
	if len(asked) > 0 {
		all += "\n\n## What people asked for after trying it\n\n" + strings.Join(asked, "\n")
	}
	return all, nil
}

// assumed marks the facts that an agent read out of a prototype as assumed. That
// the code does something does not mean that somebody wants it. What a person has
// confirmed stays confirmed.
func (s *step) assumed(run contracts.StageRun, handed contracts.HandedDocument) (contracts.HandedDocument, error) {
	if run.ItemKind != contracts.ItemKindIdea || handed.Type != contracts.DocumentTypeRequirements || len(handed.Facts) == 0 {
		return handed, nil
	}
	idea, err := store.Get[contracts.Idea](s, run.ItemId)
	if err != nil || idea.Promotes == nil {
		return handed, err
	}
	documents, err := store.List[contracts.Document](s, of(run.ItemKind, run.ItemId))
	if err != nil {
		return handed, err
	}
	confirmed := map[string]bool{}
	for _, d := range documents {
		for _, fact := range d.Facts {
			confirmed[fact.Text] = confirmed[fact.Text] || d.Type == handed.Type && fact.Trust == contracts.FactTrustConfirmed
		}
	}
	handed.Facts = slices.Clone(handed.Facts)
	for i, fact := range handed.Facts {
		handed.Facts[i].Trust = contracts.FactTrustAssumed
		if confirmed[fact.Text] {
			handed.Facts[i].Trust = contracts.FactTrustConfirmed
		}
	}
	return handed, nil
}

// partsNamed says what is missing in the split of a prototype. In any other
// split there is no part of one.
func partsNamed(idea contracts.Idea, tickets []contracts.HandedTicket) []string {
	for i := range tickets {
		if idea.Promotes == nil {
			tickets[i].FromPrototype = nil
		} else if tickets[i].FromPrototype == nil || tickets[i].Range == nil {
			return []string{partsText}
		}
	}
	return nil
}
