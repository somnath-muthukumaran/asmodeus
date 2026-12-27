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
}{
	{"PAY", "Refund reasons report", 4, []string{"You: Which reasons do people give for refunds?", "Three reasons cover most of them: a wrong size, a late parcel and a double payment."}},
	{"MER", "Merchant payouts dashboard", 40, []string{"You: Split the payouts dashboard into a list and a detail page."}},
	{"", "Loyalty points for repeat merchants?", 130, []string{"You: Would loyalty points help repeat merchants?", "They could. Two things decide it: what a point costs, and how often merchants come back.", "You: Let us think about the second one first."}},
	{"PAY", "Where is the refund ledger written?", 1500, []string{"You: Where is the refund ledger written?", "In one place, just before the refund is sent. Partial refunds use it once for each item."}},
	{"PAY", "Partial refunds", 1700, []string{"You: Why do two changes collide in Partial refunds?"}},
	{"", "Names for the new plan", 4400, []string{"You: Find five short names for the new plan."}},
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
		for _, message := range messages {
			message.ChatId = chat.Id
			s.create(message, at)
		}
	}
}
