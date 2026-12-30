package main

import (
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// chats are talks of the first Owner, the newest first. A line without a
// person in front is an answer.
var chats = []struct {
	app, title string
	age        int
	lines      []string
	// wish is what the last answer understood, if it offers to start work.
	wish *contracts.Wish
}{
	{"PAY", "Refund reasons report", 4, []string{"You: Which reasons do people give for refunds?", "Three reasons cover most of them: a wrong size, a late parcel and a double payment."}, nil},
	{"LAB", "Prices in whole cents", 25, []string{"You: Round the prices in the sandbox to whole cents.", "This is one change in one place."},
		&contracts.Wish{Kind: contracts.WishKindExact, Understood: "Round the prices in the sandbox to whole cents.",
			Risks: []contracts.RiskKind{}, State: contracts.WishStateOpen, PriceNotKnown: new(true), Yeses: new(1)}},
	{"MER", "Merchant payouts dashboard", 40, []string{"You: Split the payouts dashboard into a list and a detail page."}, nil},
	{"", "Loyalty points for repeat merchants?", 130, []string{"You: Would loyalty points help repeat merchants?", "They could. Two things decide it: what a point costs, and how often merchants come back.", "You: Let us think about the second one first."}, nil},
	{"PAY", "Where is the refund ledger written?", 1500, []string{"You: Where is the refund ledger written?", "In one place, just before the refund is sent. Partial refunds use it once for each item."}, nil},
	{"PAY", "Partial refunds", 1700, []string{"You: Why do two changes collide in Partial refunds?"}, nil},
	{"", "Names for the new plan", 4400, []string{"You: Find five short names for the new plan."}, nil},
}

func (s *sampled) chats() {
	owner := s.person("niklaus").Id
	for _, c := range chats {
		at := minutesAgo(c.age)
		chat := &contracts.Chat{PersonId: owner, Title: c.title, Private: c.app == "", LastAt: at}
		if c.app != "" {
			chat.AppId = &s.apps[c.app].Id
		}
		var messages []*contracts.Message
		for _, line := range c.lines {
			message := &contracts.Message{Text: line}
			if text, own := strings.CutPrefix(line, "You: "); own {
				message.Text, message.PersonId = text, &owner
			}
			chat.Last = message.Text
			messages = append(messages, message)
		}
		s.create(chat, at)
		if c.wish != nil {
			messages[len(messages)-1].Wishes = &[]contracts.Wish{*c.wish}
		}
		for i, message := range messages {
			message.ChatId = chat.Id
			if message.Wishes != nil {
				message.AnswersId = &messages[i-1].Id
			}
			s.create(message, at)
		}
	}
}
