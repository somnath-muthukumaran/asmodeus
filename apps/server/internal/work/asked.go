package work

import (
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// lastNote is what the person wrote who decided a card last.
func lastNote(card contracts.Decision) string {
	if len(card.Signatures) == 0 {
		return ""
	}
	return strings.TrimSpace(text(card.Signatures[len(card.Signatures)-1].Note))
}

// requestsOf are the cards that a person sent the result of a ticket back with,
// the oldest first. One that can still be taken back does not count yet.
func (s *step) requestsOf(ticketID string) ([]contracts.Decision, error) {
	cards, err := decisionsOf(s, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return nil, err
	}
	var sent []contracts.Decision
	for _, card := range cards {
		if card.Kind != contracts.DecisionKindAccept || card.State != contracts.DecisionStateSentBack || lastNote(card) == "" {
			continue
		}
		wait, err := pending(s, card)
		if err != nil {
			return nil, err
		}
		if !wait {
			sent = append(sent, card)
		}
	}
	return sent, nil
}

// asked is all that people want changed in the result of a ticket. Every agent
// that works on it hears of all of it, however often the work came back since.
func (s *step) asked(it item, repository *string) ([]contracts.AskedChange, error) {
	cards, err := s.requestsOf(it.id())
	if err != nil {
		return nil, err
	}
	checks, _, err := s.checksOf(*it.ticket)
	if err != nil {
		return nil, err
	}
	var all []contracts.AskedChange
	for _, card := range cards {
		by := card.Signatures[len(card.Signatures)-1]
		one := contracts.AskedChange{Kind: contracts.AskedChangeKindChange, PersonId: by.PersonId, At: by.At, Text: lastNote(card)}
		if i := slices.IndexFunc(checks, func(c contracts.Check) bool { return isTrue(c.Wish) && c.Text == one.Text }); i >= 0 {
			one.Check = &checks[i].Number
		}
		all = append(all, one)
	}
	remarks, _, err := remarksOf(s, it.id())
	if err != nil {
		return nil, err
	}
	for _, r := range remarks {
		if r.SentAt == nil || r.Kind == contracts.RemarkKindDismissed || repository != nil && r.RepositoryId != nil && *r.RepositoryId != *repository {
			continue
		}
		one := contracts.AskedChange{Kind: contracts.AskedChangeKindComment, PersonId: r.PersonId, At: r.At, Text: r.Text}
		if r.Kind == contracts.RemarkKindGiven {
			one.Kind = contracts.AskedChangeKindFinding
		}
		if place := placeOf(r.Remark); place != "" {
			one.Place = &place
		}
		all = append(all, one)
	}
	slices.SortStableFunc(all, func(a, b contracts.AskedChange) int { return a.At.Compare(b.At) })
	return all, nil
}

// isRequest says whether these are the words of a person that agents get apart.
func (s *step) isRequest(run contracts.StageRun, words string) (bool, error) {
	if run.ItemKind != contracts.ItemKindTicket {
		return false, nil
	}
	cards, err := s.requestsOf(run.ItemId)
	return slices.ContainsFunc(cards, func(c contracts.Decision) bool { return lastNote(c) == strings.TrimSpace(words) }), err
}

const nothingChanged = "Nothing was changed. The code is the same as before."

// unchanged is what comes back when a person asked for a change and the code is
// still what they had seen. A new text of the rules is a change as well.
func (s *step) unchanged(it item, reports []report) ([]contracts.Failure, error) {
	cards, err := s.requestsOf(it.id())
	if err != nil || len(cards) == 0 || !sameCommits(cards[len(cards)-1].Commits, commitsOf(*it.ticket)) ||
		slices.ContainsFunc(reports, func(r report) bool {
			return r.RuleChanges != nil && len(*r.RuleChanges) > 0 || withoutAgent(r.job)
		}) {
		return nil, err
	}
	return []contracts.Failure{{Check: "What a person asked for", Expected: "The code does what was asked for.", Happened: nothingChanged, Tried: []string{}}}, nil
}

// checkAsked refuses a review that does not say of each request if it is done.
func (s *step) checkAsked(it item, results []contracts.CheckResult) error {
	checks, _, err := s.checksOf(*it.ticket)
	if err != nil {
		return err
	}
	var wanted, said []string
	for _, c := range checks {
		if isTrue(c.Wish) {
			wanted = append(wanted, c.Number)
		}
	}
	for _, r := range results {
		said = append(said, r.Check)
	}
	slices.Sort(wanted)
	slices.Sort(said)
	if !slices.Equal(wanted, said) {
		return invalid("A review says of each change that a person asked for if it is done, and of nothing else.")
	}
	return nil
}
