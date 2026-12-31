package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"html"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// drawn is a screen of the sample: its folder, and what stands on it. A line
// that starts with ">" is a button, one with "!" a warning, one with "_" a field.
type drawn struct {
	app, folder, flow, name string
	version                 int
	state                   contracts.ScreenState
	lines                   []string
	empty                   string
}

var drawnScreens = []drawn{
	{"PAY", "see-payouts/payouts-list", "See payouts", "Payouts list", 1, "signed",
		[]string{"Payouts", "14 Dec · 48,200 · Scheduled", "13 Dec · 31,950 · Paid", "12 Dec · 27,400 · Paid", "11 Dec · 52,100 · Paid"},
		"No payouts yet. The first one comes a day after your first sale."},
	{"PAY", "see-payouts/payout-detail", "See payouts", "Payout detail", 1, "signed",
		[]string{"Payout of 31,950", "Expected · 13 Dec", "Paid · 13 Dec, 09:12", "Bank · ending 4417", "Orders · 42 orders, 3 refunds"}, ""},
	{"PAY", "delays/delay-alert", "Delays", "Delay alert", 2, "signed",
		[]string{"Payouts", "!Your payout of 48,200 is delayed", "16 Dec (was 14 Dec) · 48,200 · Delayed", "13 Dec · 31,950 · Paid"},
		"Every payout is on time."},
	{"PAY", "settings/payout-settings", "Settings", "Payout settings", 1, "signed",
		[]string{"Payout alerts", "Email me when a payout is delayed", "Show a banner on the Payouts page", ">Save"}, ""},
	{"PAY", "refunds/refund-form", "Refunds", "Refund form", 3, "signed",
		[]string{"Refund payment", "_Amount · 120.00 of 480.00 left", "_Reason · Damaged item", "_Note for the customer", ">Refund 120.00"},
		"There is nothing left to refund on this payment."},
	{"PAY", "refunds/refund-confirmation", "Refunds", "Refund confirmation", 2, "signed",
		[]string{"Confirm the refund", "120.00 to the card ending 4417", "Reason · Damaged item", "360.00 left on this payment", ">Confirm refund"}, ""},
	{"PAY", "refund-status/refund-status", "Refund status", "Refund status", 2, "signed",
		[]string{"Your refund", "Asked · 9 Dec", "Sent to your bank · 10 Dec", "Arrives by 14 Dec"}, ""},
	{"PAY", "disputes/disputes-list", "Disputes", "Disputes list", 1, "in_review",
		[]string{"Disputes", "Order 10482 · 480.00 · Answer by 28 Dec", "Order 10311 · 75.00 · Answer by 2 Jan"}, "No disputes. Good."},
	{"PAY", "disputes/dispute-overview", "Disputes", "Dispute overview", 1, "in_review",
		[]string{"Dispute of 480.00", "Order 10482 · the bank took the money back", "_Your answer", ">Send the evidence"}, ""},
	{"MER", "merchant-dashboard", "Other screens", "Merchant dashboard", 1, "drawing",
		[]string{"Today", "12,480.00", "38 orders · 2 refunds", "Store credit still open · 640.00"}, ""},
}

func pageOf(title string, lines []string) string {
	var b strings.Builder
	b.WriteString("<!doctype html>\n<html lang=\"en\">\n<meta charset=\"utf-8\">\n<title>" + html.EscapeString(title) + `</title>
<style>
body { margin: 0; padding: 48px 56px; background: #fff; color: #1f2328; font: 26px/1.4 system-ui, sans-serif; }
h1 { margin: 0 0 16px; font-size: 44px; }
p { margin: 0; padding: 14px 0; border-bottom: 1px solid #e4e6ea; }
.field { margin: 12px 0; padding: 14px 18px; border: 1px solid #c9cdd3; border-radius: 10px; }
.warn { margin: 12px 0; padding: 16px 20px; border: 1px solid #f1d9a6; border-radius: 10px; background: #fff6e5; font-weight: 600; }
button { margin-top: 18px; padding: 14px 26px; border: 0; border-radius: 10px; background: #1f2328; color: #fff; font: inherit; font-weight: 600; }
</style>
`)
	for i, line := range lines {
		words := html.EscapeString(strings.TrimLeft(line, ">!_"))
		switch {
		case i == 0:
			b.WriteString("<h1>" + words + "</h1>\n")
		case strings.HasPrefix(line, ">"):
			b.WriteString("<button>" + words + "</button>\n")
		case strings.HasPrefix(line, "!"):
			b.WriteString("<p class=\"warn\">" + words + "</p>\n")
		case strings.HasPrefix(line, "_"):
			b.WriteString("<p class=\"field\">" + words + "</p>\n")
		default:
			b.WriteString("<p>" + words + "</p>\n")
		}
	}
	return b.String()
}

func (s *sampled) screens() {
	kept := map[string]bool{}
	keep := func(file, text string) *contracts.ScreenFile {
		sum := sha256.Sum256([]byte(text))
		print := hex.EncodeToString(sum[:])
		body, err := json.Marshal(text)
		check(err)
		if !kept[print] {
			check(s.tx.KeepReport("design/"+print, 1, body))
			kept[print] = true
		}
		return &contracts.ScreenFile{File: file, Fingerprint: print}
	}
	for _, d := range drawnScreens {
		screen := &contracts.Screen{
			AppId: s.apps[d.app].Id, RepositoryId: s.repos[d.app][len(s.repos[d.app])-1].Id, Folder: d.folder, Flow: d.flow, Name: d.name,
		}
		for version := 1; version <= d.version; version++ {
			// Each version before shows one line less.
			lines, until := d.lines[:len(d.lines)-min(d.version-version, len(d.lines)-2)], d.state
			if version < d.version {
				until = contracts.ScreenStateSigned
			}
			screen.Version, screen.State, screen.Signature = version, contracts.ScreenStateDrawing, nil
			screen.Files = contracts.ScreenFiles{Main: keep(d.folder+"/default.html", pageOf(d.name, lines))}
			prints := screen.Files.Main.File + "\x00" + screen.Files.Main.Fingerprint + "\x00"
			if d.empty != "" {
				screen.Files.Empty = keep(d.folder+"/empty.html", pageOf(d.name, []string{d.lines[0], d.empty}))
				prints += screen.Files.Empty.File + "\x00" + screen.Files.Empty.Fingerprint + "\x00"
			}
			sum := sha256.Sum256([]byte(prints))
			screen.Fingerprint = new(hex.EncodeToString(sum[:]))
			at := daysAgo(4 + 3*(d.version-version))
			if version == 1 {
				s.create(screen, at)
			} else {
				s.change(store.Change{Object: screen}, at)
			}
			for _, state := range []contracts.ScreenState{"in_review", "signed"} {
				if screen.State == until {
					break
				}
				screen.State = state
				if state == "signed" {
					ishaan := s.person("ishaan")
					screen.Signature = &contracts.Signature{PersonId: ishaan.Id, Role: ishaan.Roles[0], At: at.Add(time.Hour)}
				}
				s.change(store.Change{Object: screen}, at.Add(time.Hour))
			}
		}
		s.drawn = append(s.drawn, *screen)
		for _, c := range screenComments {
			if c.folder == d.folder {
				one := &contracts.ScreenComment{
					ScreenId: screen.Id, FileState: "main", X: c.x, Y: c.y, Version: screen.Version, PersonId: s.person(c.who).Id,
					Text: c.text, Replies: []contracts.DocumentReply{},
				}
				if c.answer != "" {
					one.Replies = append(one.Replies, contracts.DocumentReply{PersonId: s.person("ishaan").Id, At: minutesAgo(50), Text: c.answer})
				}
				s.create(one, minutesAgo(90))
			}
		}
	}
}

var screenComments = []struct {
	folder       string
	x, y         int
	who          string
	text, answer string
}{
	{"disputes/dispute-overview", 420, 70, "priya", "Say the deadline here. It is what people look for first.", ""},
	{"disputes/dispute-overview", 200, 330, "sana", "Can one send this without a file?", "Yes. A text is enough."},
}

// onCard are the screens that a card about an idea shows: those that wait.
func (s *sampled) onCard(card *contracts.Decision, item string) {
	if card.Kind != contracts.DecisionKindLook || item != "IDEA-16" {
		return
	}
	for _, screen := range s.drawn {
		if screen.State == contracts.ScreenStateInReview {
			card.Versions = append(card.Versions, contracts.DocumentRef{DocumentId: screen.Id, Version: screen.Version, Fingerprint: *screen.Fingerprint})
		}
	}
}

// designerChat is what Ishaan wrote to the Designer about the disputes, and what
// was drawn for it.
func (s *sampled) designerChat() {
	who, idea := s.person("ishaan").Id, s.ideas["IDEA-16"]
	at := minutesAgo(110)
	chat := &contracts.Chat{PersonId: who, AppId: &idea.AppId, IdeaId: &idea.Id, Designs: new(true), LastAt: at}
	s.create(chat, at)
	asked := &contracts.Message{ChatId: chat.Id, PersonId: &who, Text: "Draw the list and one dispute. Show the last day to answer in both.",
		Asks: new(true), Step: new(contracts.MessageStepDone)}
	s.create(asked, at)
	drawing := &contracts.Drawing{AppId: idea.AppId, IdeaId: &idea.Id, MessageId: &asked.Id}
	for _, screen := range s.drawn {
		if screen.Flow != "Disputes" {
			continue
		}
		drawing.Files = append(drawing.Files, contracts.DrawingFile{
			RepositoryId: screen.RepositoryId, ScreenId: screen.Id, Name: screen.Name, FileState: contracts.ScreenFileStateMain,
			File: screen.Files.Main.File, After: &screen.Files.Main.Fingerprint, State: contracts.DrawingStateWritten,
		})
	}
	s.create(drawing, minutesAgo(104))
	s.create(&contracts.Message{ChatId: chat.Id, AnswersId: &asked.Id, DrawingId: &drawing.Id,
		Text: "Both screens are drawn. The list shows the disputes with the nearest last day first."}, minutesAgo(104))
}
