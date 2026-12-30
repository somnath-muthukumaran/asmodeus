package work

import (
	"slices"
	"strings"
	"time"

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
		one := contracts.AskedChange{Kind: contracts.AskedChangeKindChange, PersonId: by.PersonId, At: by.At, Text: cover(lastNote(card))}
		if c, ok := checkOf(checks, card); ok {
			one.Check = &c.Number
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
		all = append(all, askedRemark(r))
	}
	slices.SortStableFunc(all, func(a, b contracts.AskedChange) int { return a.At.Compare(b.At) })
	return all, nil
}

// checkOf is the check that the words of a card became.
func checkOf(checks []contracts.Check, card contracts.Decision) (contracts.Check, bool) {
	i := slices.IndexFunc(checks, func(c contracts.Check) bool { return isTrue(c.Wish) && c.Text == lastNote(card) })
	if i < 0 {
		return contracts.Check{}, false
	}
	return checks[i], true
}

func askedRemark(r remark) contracts.AskedChange {
	one := contracts.AskedChange{Kind: contracts.AskedChangeKindComment, PersonId: r.PersonId, At: r.At, Text: r.Text}
	if r.Kind == contracts.RemarkKindGiven {
		one.Kind = contracts.AskedChangeKindFinding
	}
	if place := placeOf(r.Remark); place != "" {
		one.Place = &place
	}
	return one
}

// changeRequests are what people sent the result of a ticket back with, each with
// the comments and findings that went along, the oldest first. One that can still
// be taken back is among them.
func (s *step) changeRequests(it item) ([]contracts.ChangeRequest, error) {
	cards, err := decisionsOf(s, contracts.ItemKindTicket, it.id())
	if err != nil {
		return nil, err
	}
	cards = slices.DeleteFunc(cards, func(c contracts.Decision) bool {
		return c.Kind != contracts.DecisionKindAccept || c.State != contracts.DecisionStateSentBack || lastNote(c) == ""
	})
	if len(cards) == 0 {
		return nil, nil
	}
	checks, _, err := s.checksOf(*it.ticket)
	if err != nil {
		return nil, err
	}
	remarks, _, err := remarksOf(s, it.id())
	if err != nil {
		return nil, err
	}
	all := []contracts.ChangeRequest{}
	for i, card := range cards {
		by := card.Signatures[len(card.Signatures)-1]
		one := contracts.ChangeRequest{PersonId: by.PersonId, At: by.At, Text: cover(lastNote(card)), Along: []contracts.AskedChange{}, Done: []string{}}
		if card.Answer != nil {
			stage := contracts.StageKey(*card.Answer)
			one.Stage = &stage
		}
		if c, ok := checkOf(checks, card); ok {
			one.State = &c.State
		}
		for _, r := range remarks {
			if r.Kind == contracts.RemarkKindDismissed || r.At.After(by.At) {
				continue
			}
			// Sent before this one was written: it went with an earlier one. Not
			// sent yet, it waits for the next build, which is that of the last one.
			if r.SentAt == nil && i == len(cards)-1 ||
				r.SentAt != nil && !r.SentAt.Before(by.At) && (i == len(cards)-1 || r.SentAt.Before(lastSigned(cards[i+1]))) {
				one.Along = append(one.Along, askedRemark(r))
			}
		}
		all = append(all, one)
	}
	return all, nil
}

func lastSigned(card contracts.Decision) time.Time { return card.Signatures[len(card.Signatures)-1].At }

// askedLast is the last thing that a person asked for, and what became of it.
func (s *step) askedLast(it item) (*contracts.ChangeRequest, error) {
	all, err := s.changeRequests(it)
	if err != nil || len(all) == 0 {
		return nil, err
	}
	last := all[len(all)-1]
	reports, err := s.buildReports(it.id())
	if err != nil {
		return nil, err
	}
	for _, r := range reports {
		// What was built before it says nothing about it.
		if r.job.CreatedAt.Before(last.At) {
			continue
		}
		for _, done := range r.Handover.Done {
			last.Done = append(last.Done, cover(done))
		}
	}
	return &last, nil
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
