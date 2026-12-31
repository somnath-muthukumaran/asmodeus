package main

import (
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// knowledge are the written pages of the payments app, and two that agents
// looked for.
func (s *sampled) knowledge() {
	app := s.apps["PAY"].Id
	runbooks := &contracts.KnowledgeFolder{AppId: &app, Name: "Runbooks", Parent: "engineering"}
	s.create(runbooks, daysAgo(40))
	written := func(shared bool, folder, title, text, owner, note string, days int, review string) *contracts.Page {
		at := daysAgo(days)
		page := &contracts.Page{
			AppId: &app, Folder: folder, Title: title, Text: text, OwnerId: s.person(owner).Id, Version: 1, State: contracts.PageStateDraft,
			Versions: []contracts.PageVersion{{Number: 1, At: at, ById: &s.person(owner).Id, Title: title, Text: text}},
		}
		if shared {
			page.AppId = nil
		}
		if note != "" {
			page.Version = 2
			page.Versions[0].At = at.AddDate(0, 0, -20)
			page.Versions = append(page.Versions, contracts.PageVersion{Number: 2, At: at, ById: &s.person(owner).Id, Title: title, Text: text, Note: &note})
		}
		if review != "" {
			page.ReviewDate = &review
		}
		s.create(page, at)
		for _, state := range []contracts.PageState{contracts.PageStateInReview, contracts.PageStateCurrent} {
			page.State = state
			s.change(store.Change{Object: page}, at)
		}
		return page
	}
	past, coming := daysAgo(6).Format(time.DateOnly), daysAgo(-60).Format(time.DateOnly)
	written(true, "shared", "How we write to customers", "Short sentences, the amount first, and never a promise we cannot keep.\n", "priya", "", 30, coming)
	written(false, "product", "Glossary", "## Refund\n\nMoney that goes back to a customer, in full or for a part of an order.\n\n## Payout\n\nMoney that we send to a shop, once a day.\n", "priya", "", 21, coming)
	written(false, "product", "Business rules", "- A refund is possible for 180 days.\n- Tax goes back with the item it belongs to.\n- Support may refund up to 500 dollars alone.\n", "priya", "Support may refund more", 9, coming)
	written(false, "engineering", "Conventions", "## Errors\n\nEvery error has a code that the web app can show in words.\n\n## Money\n\nAmounts are whole cents, never fractions.\n", "kavya", "", 14, coming)
	failures := written(false, runbooks.Id, "Refund failures", "## Retrying a failed refund\n\nFind the refund in the `refunds-retry` queue and send it again. If it fails three times, ask the payments on-call.\n", "sana", "Whom to ask when it goes on", 26, past)
	if !s.alone {
		s.create(&contracts.PageComment{PageId: failures.Id, PersonId: s.person("rahul").Id, Text: "Step 1 names the old queue. Is it payments-retry now?"}, daysAgo(2))
	}
	missed := func(title, folder string, who []contracts.AgentKey, item string) *contracts.KnowledgeGap {
		gap := &contracts.KnowledgeGap{AppId: app, Title: title, Folder: folder, Searches: []contracts.GapSearch{}}
		for i, agent := range who {
			gap.Searches = append(gap.Searches, contracts.GapSearch{
				JobId: title + string(rune('a'+i)), At: daysAgo(i + 1), Agent: agent, ItemKind: contracts.ItemKindTicket, ItemId: s.tickets[item].Id,
			})
		}
		s.create(gap, daysAgo(1))
		return gap
	}
	missed("Refund reasons and their codes", "product", []contracts.AgentKey{"builder", "builder", "tester", "builder"}, "PAY-131")
	missed("How the support console shows refunds", "design", []contracts.AgentKey{"builder"}, "PAY-131")
	found := missed("How a payout is calculated", "architecture", []contracts.AgentKey{"planner"}, "PAY-150")
	text := "A payout is the sum of the payments of a day, less refunds and fees. (src/payouts/sum.ts)\n\n## Still open\n\n- What happens when refunds are more than payments?\n"
	draft := &contracts.Page{
		AppId: &app, Folder: found.Folder, Title: found.Title, Text: text, OwnerId: s.person("kavya").Id, Version: 1, State: contracts.PageStateDraft, GapId: &found.Id,
		Versions: []contracts.PageVersion{{Number: 1, At: daysAgo(1), Title: found.Title, Text: text, Note: new("Written by an agent from the code")}},
	}
	s.create(draft, daysAgo(1))
	draft.State = contracts.PageStateInReview
	s.change(store.Change{Object: draft}, daysAgo(1))
	found.PageId = &draft.Id
	s.change(store.Change{Object: found}, daysAgo(1))
}
