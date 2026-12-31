package api

import (
	"context"
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var sevenRoles = []contracts.Role{"owner", "admin", "lead", "product", "design", "developer", "qa"}

// team is an organisation with one person for each role. The session of each is
// the name of the role.
type team struct {
	*env
	people map[contracts.Role]contracts.Person
}

func newTeam(t *testing.T) *team {
	t.Helper()
	e := &team{newEnv(t), map[contracts.Role]contracts.Person{}}
	testkit.Save(t, e.store, &contracts.Organisation{Name: "Us", TimeZone: "UTC", OwnerIds: []string{e.me.Id}})
	for _, role := range sevenRoles {
		e.people[role] = testkit.Person(t, e.store, "The "+string(role), role)
		if err := setSession(e.env, string(role), e.people[role].Id); err != nil {
			t.Fatal(err)
		}
	}
	return e
}

func (e *team) as(role contracts.Role, method, path string, body any) response {
	e.t.Helper()
	before := e.token
	defer func() { e.token = before }()
	e.token = string(role)
	return e.send(method, path, body)
}

func box(feature contracts.Feature, role contracts.Role, level contracts.Level) contracts.AccessChanges {
	return contracts.AccessChanges{Changes: []contracts.AccessChange{{Feature: feature, Role: role, Level: level}}}
}

func (e *team) change(role contracts.Role, feature contracts.Feature, who contracts.Role, level contracts.Level) response {
	e.t.Helper()
	return e.as(role, "PUT", "/access", box(feature, who, level))
}

func (e *team) ideaOf(role contracts.Role, state contracts.IdeaState) contracts.Idea {
	e.t.Helper()
	idea := e.idea("An idea of " + string(role))
	stored := testkit.Get[contracts.Idea](e.t, e.store, idea.Id)
	stored.OwnerId = e.people[role].Id
	for _, next := range []contracts.IdeaState{"new", "discovery", "requirements", "screen_map", "screens", "split", "in_build"} {
		stored.State = next
		testkit.Save(e.t, e.store, &stored)
		if next == state {
			return stored
		}
	}
	e.t.Fatal(state)
	return stored
}

func (e *team) ticketOf(role contracts.Role) contracts.Ticket {
	e.t.Helper()
	stored := testkit.Get[contracts.Ticket](e.t, e.store, e.ticket("").Id)
	stored.OwnerId = e.people[role].Id
	testkit.Save(e.t, e.store, &stored)
	return stored
}

// Each request is sent past the app for each of the seven roles. The answers
// come from the same file as those of the app.
func TestEveryRoleAtEveryAddress(t *testing.T) {
	content, err := os.ReadFile("../../../../packages/contracts/testdata/access.json")
	if err != nil {
		t.Fatal(err)
	}
	var table []struct {
		Feature                           contracts.Feature
		Role                              contracts.Role
		View, ChangeOwn, ChangeOthers, Do bool
	}
	if err := json.Unmarshal(content, &table); err != nil {
		t.Fatal(err)
	}
	may := func(role contracts.Role, feature contracts.Feature, what string) bool {
		if what == "owner" {
			return role == contracts.RoleOwner
		}
		for _, one := range table {
			if one.Role == role && one.Feature == feature {
				return map[string]bool{"view": one.View, "own": one.ChangeOwn, "others": one.ChangeOthers, "do": one.Do}[what]
			}
		}
		t.Fatal(role, feature)
		return false
	}
	type question struct {
		feature contracts.Feature
		what    string
	}
	e := newTeam(t)
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "1"}), 201)
	early := e.ideaOf("owner", contracts.IdeaStateDiscovery)
	split := e.ideaOf("owner", contracts.IdeaStateInBuild)
	ticket := e.ticketOf("owner")
	task := contracts.Task{TicketId: ticket.Id, RepositoryId: e.repo.Id, State: contracts.TaskStateNotStarted, Flags: []contracts.Flag{}}
	testkit.Save(t, e.store, &task)
	document := testkit.Document(t, e.store, "idea", early.Id, "text")
	comment := contracts.DocumentComment{DocumentId: document.Id, PersonId: "somebody", Text: "x", Replies: []contracts.DocumentReply{}}
	suggestion := contracts.Suggestion{DocumentId: document.Id, Kind: "add", State: "open", SuggestedBy: "agent"}
	testkit.Save(t, e.store, &comment, &suggestion)
	run := contracts.StageRun{ItemKind: "ticket", ItemId: ticket.Id, Stage: "build", Attempt: 1, State: "waiting"}
	testkit.Save(t, e.store, &run)
	job := contracts.Job{StageRunId: run.Id, Size: "standard", Attempt: 1}
	testkit.Save(t, e.store, &job)
	card := testkit.Card(t, e.store, "what", "idea", early.Id, []contracts.Role{"product"})
	start := func(kind contracts.ItemKind, id string) contracts.StartCommand { return startCommand(kind, id) }

	for _, c := range []struct {
		method, path string
		body         any
		ask          []question
	}{
		{"GET", "/me", nil, nil},
		{"GET", "/people", nil, nil},
		{"GET", "/people/details", nil, []question{{"people", "view"}}},
		{"PATCH", "/people/none", contracts.PersonChange{}, []question{{"people", "others"}}},
		{"GET", "/people/none/holds", nil, []question{{"people", "view"}}},
		{"PUT", "/people/none/stand-in", contracts.StandInChange{PersonId: "x", BackOn: "2026-03-09"}, []question{{"people", "others"}}},
		{"DELETE", "/people/none/stand-in", nil, []question{{"people", "others"}}},
		{"POST", "/people/none/deactivate", contracts.Deactivation{PersonId: "x"}, []question{{"people", "others"}}},
		{"POST", "/people/none/reactivate", nil, []question{{"people", "others"}}},
		{"POST", "/people/none/invitation", nil, []question{{"people", "others"}}},
		{"DELETE", "/people/none/invitation", nil, []question{{"people", "others"}}},
		{"GET", "/notifications", nil, nil},
		{"PUT", "/notifications", contracts.NotificationSettings{Events: []contracts.NotificationChoice{}, Email: "off"}, nil},
		{"POST", "/notices/take", contracts.TakeNotices{}, nil},
		{"GET", "/invitations", nil, nil},
		{"POST", "/invitations/none", contracts.InvitationAnswer{Joins: true}, nil},
		{"GET", "/computers", nil, nil},
		{"DELETE", "/computers", nil, nil},
		{"DELETE", "/computers/none", nil, nil},
		{"GET", "/last-visit?from=2026-01-01T00:00:00Z", nil, nil},
		{"GET", "/first-steps", nil, nil},
		{"GET", "/tool-checks", nil, nil},
		{"POST", "/tool-checks", contracts.CheckTools{}, nil},
		{"POST", "/tool-checks/take", nil, nil},
		{"PUT", "/tool-checks/codex", contracts.ToolCheckResult{Found: "works"}, nil},
		{"GET", "/organisation", nil, []question{{"settings", "view"}}},
		{"PATCH", "/organisation", contracts.OrganisationChange{Revision: 99}, []question{{"settings", "others"}}},
		{"DELETE", "/organisation", contracts.OrganisationDeletion{Name: "wrong"}, []question{{"", "owner"}}},
		{"POST", "/organisation/offer", contracts.OwnerOffer{PersonId: "none"}, []question{{"", "owner"}}},
		{"DELETE", "/organisation/offer", nil, []question{{"", "owner"}}},
		{"POST", "/organisation/offer/answer", contracts.OwnerAnswer{}, nil},
		{"GET", "/organisation/export", nil, []question{{"", "owner"}}},
		{"GET", "/move", nil, []question{{"settings", "view"}}},
		{"POST", "/move", contracts.MoveStart{Address: "http://example.com", Code: "x", Email: "a@example.com"}, []question{{"", "owner"}}},
		{"DELETE", "/move", nil, []question{{"", "owner"}}},
		{"POST", "/move/sign-in", contracts.MoveSignIn{Way: "email"}, []question{{"", "owner"}}},
		{"POST", "/move/sign-in/finish", contracts.MoveLink{Link: "x"}, []question{{"", "owner"}}},
		{"POST", "/move/finish", nil, []question{{"", "owner"}}},
		{"POST", "/move/back", nil, nil},
		{"DELETE", "/move/old-data", nil, []question{{"", "owner"}}},
		{"POST", "/departure", nil, []question{{"", "owner"}}},
		{"GET", "/departure", nil, []question{{"", "owner"}}},
		{"DELETE", "/departure", nil, []question{{"", "owner"}}},
		{"POST", "/departure/finish", nil, []question{{"", "owner"}}},
		{"GET", "/departure/records", nil, []question{{"", "owner"}}},
		{"GET", "/departure/files/1", nil, []question{{"", "owner"}}},
		{"GET", "/apps", nil, nil},
		{"GET", "/events", nil, nil},
		{"GET", "/ideas", nil, []question{{"ideas", "view"}}},
		{"GET", "/ideas/" + split.Id, nil, []question{{"ideas", "view"}}},
		{"GET", "/ideas/" + early.Id, nil, []question{{"ideas", "view"}, {"early", "view"}}},
		{"GET", "/documents?itemKind=idea&itemId=" + early.Id, nil, []question{{"early", "view"}}},
		{"GET", "/documents/" + document.Id, nil, []question{{"early", "view"}}},
		{"GET", "/stage-runs?itemKind=idea&itemId=" + early.Id, nil, []question{{"early", "view"}}},
		{"GET", "/decisions?itemKind=idea&itemId=" + early.Id, nil, []question{{"early", "view"}}},
		{"GET", "/decisions/" + card.Id, nil, []question{{"early", "view"}}},
		{"PATCH", "/ideas/" + split.Id, contracts.IdeaChange{Revision: 99}, []question{{"ideas", "others"}}},
		{"PATCH", "/ideas/" + early.Id, contracts.IdeaChange{Revision: 99}, []question{{"ideas", "others"}, {"early", "view"}}},
		{"POST", "/commands/change-document", contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: document.Id, Content: "x", Revision: 99},
			[]question{{"ideas", "others"}, {"early", "view"}}},
		{"GET", "/documents/" + document.Id + "/versions", nil, []question{{"early", "view"}}},
		{"GET", "/documents/" + document.Id + "/versions/1", nil, []question{{"early", "view"}}},
		{"GET", "/documents/" + document.Id + "/comments", nil, []question{{"early", "view"}}},
		{"GET", "/documents/" + document.Id + "/suggestions", nil, []question{{"early", "view"}}},
		{"GET", "/documents/filed", nil, nil},
		{"POST", "/documents/filed", contracts.FiledReport{Files: []contracts.FiledFile{{DocumentId: document.Id, Content: "text"}}}, []question{{"early", "view"}}},
		{"POST", "/commands/comment-on-document", contracts.CommentOnDocumentCommand{CommandId: id(), DocumentId: document.Id, PartId: "1", Words: "none", Text: "x"},
			[]question{{"early", "view"}}},
		{"POST", "/commands/answer-comment", contracts.AnswerCommentCommand{CommandId: id(), CommentId: comment.Id, Text: "x"}, []question{{"early", "view"}}},
		{"POST", "/commands/resolve-comment", contracts.ResolveCommentCommand{CommandId: id(), CommentId: comment.Id, Resolved: true},
			[]question{{"ideas", "others"}, {"early", "view"}}},
		{"POST", "/commands/suggest-change", contracts.SuggestChangeCommand{CommandId: id(), DocumentId: document.Id, Changes: []contracts.SuggestedChange{{Kind: "add"}}},
			[]question{{"early", "view"}}},
		{"POST", "/commands/answer-suggestion", contracts.AnswerSuggestionCommand{CommandId: id(), SuggestionId: suggestion.Id},
			[]question{{"ideas", "others"}, {"early", "view"}}},
		{"GET", "/idea-progress", nil, []question{{"ideas", "view"}}},
		{"POST", "/commands/want", contracts.WantCommand{CommandId: id(), IdeaId: early.Id, Wanted: true}, []question{{"early", "view"}}},
		{"POST", "/commands/bring-document", contracts.BringDocumentCommand{CommandId: id(), IdeaId: early.Id, Type: "requirements", Content: "x"},
			[]question{{"ideas", "others"}, {"early", "view"}}},
		{"POST", "/commands/decline", contracts.DeclineCommand{CommandId: id(), IdeaId: early.Id, Reason: "x"}, []question{{"start", "do"}, {"early", "view"}}},
		{"POST", "/commands/send-idea", contracts.SendIdeaCommand{CommandId: id(), IdeaId: early.Id}, []question{{"ideas", "others"}, {"early", "view"}}},
		{"DELETE", "/ideas/" + early.Id, nil, []question{{"ideas", "others"}, {"early", "view"}}},
		{"POST", "/commands/archive", contracts.ArchiveCommand{CommandId: id(), IdeaId: early.Id}, []question{{"ideas", "others"}, {"early", "view"}}},
		{"GET", "/ideas/" + early.Id + "/conversation", nil, []question{{"ideas", "view"}, {"early", "view"}}},
		{"POST", "/ideas/" + early.Id + "/messages", contracts.NewItemMessage{CommandId: id(), Text: "Go on", Kind: "instruction"}, []question{{"running", "others"}, {"ideas", "view"}, {"early", "view"}}},
		{"POST", "/commands/reopen", contracts.ReopenCommand{CommandId: id(), IdeaId: early.Id}, []question{{"start", "do"}, {"early", "view"}}},
		{"POST", "/commands/promote", contracts.PromoteCommand{CommandId: id(), ItemKind: "idea", ItemId: early.Id, Strategy: "mvp"}, []question{{"ideas", "view"}, {"early", "view"}}},
		{"POST", "/commands/start", start("idea", split.Id), []question{{"start", "do"}}},
		{"POST", "/commands/start", start("idea", early.Id), []question{{"start", "do"}, {"early", "view"}}},
		{"GET", "/tickets", nil, []question{{"tickets", "view"}}},
		{"GET", "/tickets/" + ticket.Id, nil, []question{{"tickets", "view"}}},
		{"GET", "/tasks?ticketId=" + ticket.Id, nil, []question{{"tickets", "view"}}},
		{"GET", "/tasks/" + task.Id, nil, []question{{"tickets", "view"}}},
		{"PATCH", "/tickets/" + ticket.Id, contracts.TicketChange{Revision: 99}, []question{{"tickets", "others"}}},
		{"PATCH", "/tasks/" + task.Id, contracts.TaskChange{Revision: 99}, []question{{"tickets", "others"}}},
		{"POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), TicketId: &ticket.Id}, []question{{"tickets", "others"}}},
		{"POST", "/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: "idea", ItemId: early.Id}, []question{{"cancel", "do"}, {"early", "view"}}},
		{"POST", "/commands/pause", contracts.PauseCommand{CommandId: id(), ItemKind: "ticket", ItemId: ticket.Id}, []question{{"running", "others"}}},
		{"POST", "/commands/continue", contracts.ContinueCommand{CommandId: id(), ItemKind: "ticket", ItemId: ticket.Id}, []question{{"running", "others"}}},
		{"POST", "/jobs/" + job.Id + "/messages", contracts.NewJobMessage{Text: "hello"}, []question{{"running", "others"}}},
		{"GET", "/jobs/" + job.Id + "/briefings", nil, []question{{"running", "view"}}},
		{"GET", "/runs", nil, []question{{"running", "view"}}},
		{"GET", "/runs/" + job.Id, nil, []question{{"running", "view"}, {"tickets", "view"}}},
		{"GET", "/jobs/" + job.Id + "/steps", nil, []question{{"running", "view"}, {"tickets", "view"}}},
		{"GET", "/tickets/" + ticket.Id + "/checks", nil, []question{{"tickets", "view"}}},
		{"GET", "/tickets/" + ticket.Id + "/checks/pictures/" + job.Id + ".1", nil, []question{{"tickets", "view"}}},
		{"POST", "/commands/run-checks", contracts.RunChecksCommand{CommandId: id(), TicketId: ticket.Id, Commits: []contracts.RepositoryCommit{}},
			[]question{{"tickets", "others"}}},
		{"GET", "/tickets/" + ticket.Id + "/changes", nil, []question{{"tickets", "view"}}},
		{"GET", "/tickets/" + ticket.Id + "/changes/file?checkpoint=" + job.Id + ".1&path=a", nil, []question{{"tickets", "view"}}},
		{"GET", "/tickets/" + ticket.Id + "/open", nil, []question{{"tickets", "view"}}},
		{"POST", "/tickets/" + ticket.Id + "/open", nil, []question{{"tickets", "view"}}},
		{"DELETE", "/tickets/" + ticket.Id + "/open", nil, []question{{"tickets", "view"}}},
		{"POST", "/openings/take", nil, nil},
		{"PUT", "/openings/none/report", contracts.OpeningReport{Reached: "failed"}, nil},
		{"POST", "/commands/comment", contracts.CommentCommand{CommandId: id(), TicketId: ticket.Id, RepositoryId: "r", Path: "a", Line: 1, Commit: "c", Text: "x"},
			[]question{{"tickets", "others"}}},
		{"POST", "/commands/settle-finding", contracts.SettleFindingCommand{CommandId: id(), TicketId: ticket.Id, FindingId: "f", How: "give"},
			[]question{{"tickets", "others"}}},
		{"POST", "/commands/change-rules", contracts.ChangeRulesCommand{CommandId: id(), TicketId: ticket.Id, ChangeIds: []string{"x"}, Commits: []contracts.RepositoryCommit{}},
			[]question{{"tickets", "view"}}},
		{"GET", "/tickets/" + ticket.Id + "/conflict", nil, []question{{"tickets", "view"}}},
		{"POST", "/commands/check-conflict", contracts.CheckConflictCommand{CommandId: id(), TicketId: ticket.Id, DecisionId: "d", Files: []contracts.SettledFile{{Path: "a", Text: "x"}}},
			[]question{{"tickets", "view"}}},
		{"POST", "/commands/pause-all", contracts.PauseAllCommand{}, []question{{"pause", "do"}}},
		{"POST", "/commands/continue-all", contracts.PauseAllCommand{}, []question{{"pause", "do"}}},
		{"POST", "/commands/ask-owner", contracts.AskOwnerCommand{CommandId: id(), JobId: job.Id}, []question{{"running", "view"}}},
		{"POST", "/commands/hand-off", contracts.HandOffCommand{CommandId: id(), JobId: job.Id}, []question{{"running", "others"}}},
		{"GET", "/jobs/" + job.Id + "/hand-off", nil, []question{{"running", "others"}}},
		{"GET", "/providers", nil, []question{{"settings", "view"}}},
		{"PUT", "/providers/codex/reminders/none", nil, []question{{"settings", "others"}}},
		{"DELETE", "/providers/codex/reminders/none", nil, []question{{"settings", "others"}}},
		{"GET", "/provider-rules", nil, []question{{"settings", "view"}}},
		{"PUT", "/provider-rules", contracts.ProviderRules{}, []question{{"settings", "others"}}},
		{"GET", "/strategies", nil, nil},
		{"POST", "/strategies", contracts.StrategyCopy{}, []question{{"settings", "others"}}},
		{"PUT", "/strategies/mvp", contracts.Strategy{}, []question{{"settings", "others"}}},
		{"DELETE", "/strategies/mvp", nil, []question{{"settings", "others"}}},
		{"POST", "/strategies/mvp/reset", nil, []question{{"settings", "others"}}},
		{"PUT", "/default-strategy", contracts.StrategyChoice{}, []question{{"settings", "others"}}},
		{"GET", "/apps/" + e.app.Id + "/ai-team", nil, []question{{"models", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/ai-team/price", contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{}}, []question{{"costs", "view"}}},
		{"PUT", "/apps/" + e.app.Id + "/ai-team", contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{{Key: "builder",
			Setup: contracts.AgentSetup{Effort: new(contracts.EffortLow)}, Revision: 99}}}, nil},
		{"POST", "/apps/" + e.app.Id + "/agents", contracts.NewAgent{}, []question{{"instr", "view"}}},
		{"DELETE", "/apps/" + e.app.Id + "/agents/none", nil, []question{{"instr", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/agents/none/add", contracts.DraftAgent{}, []question{{"instr", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/ai-team/words", contracts.AboutInstructions{}, []question{{"instr", "view"}}},
		{"GET", "/apps/" + e.app.Id + "/knowledge", nil, []question{{"knowledge", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/knowledge/folders", contracts.NewFolder{}, []question{{"knowledge", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/knowledge/folders/none", contracts.FolderChange{}, []question{{"knowledge", "others"}}},
		{"GET", "/apps/" + e.app.Id + "/knowledge/pages/none", nil, []question{{"knowledge", "view"}}},
		{"PUT", "/apps/" + e.app.Id + "/knowledge/pages/none/read", contracts.PageDraftAnswer{}, []question{{"knowledge", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/knowledge/pages/none/comments", contracts.NewPageComment{}, []question{{"knowledge", "view"}}},
		{"DELETE", "/apps/" + e.app.Id + "/knowledge/pages/none/comments/none", nil, []question{{"knowledge", "view"}}},
		{"PUT", "/apps/" + e.app.Id + "/knowledge/gaps/none", contracts.GapChange{}, []question{{"knowledge", "others"}}},
		{"POST", "/apps/" + e.app.Id + "/knowledge/gaps/none/draft", nil, []question{{"knowledge", "view"}}},
		{"GET", "/apps/" + e.app.Id + "/skills", nil, []question{{"skills", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/skills", contracts.NewSkill{}, []question{{"skills", "others"}}},
		{"POST", "/apps/" + e.app.Id + "/skills/words", contracts.AboutSkill{}, []question{{"skills", "others"}}},
		{"GET", "/apps/" + e.app.Id + "/skills/none", nil, []question{{"skills", "view"}}},
		{"PUT", "/apps/" + e.app.Id + "/skills/none", contracts.SkillChange{}, []question{{"skills", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/skills/none/off", contracts.SkillSwitch{}, []question{{"skills", "others"}}},
		{"DELETE", "/apps/" + e.app.Id + "/skills/none", nil, []question{{"skills", "others"}}},
		{"GET", "/apps/" + e.app.Id + "/tool-rules", nil, []question{{"settings", "view"}}},
		{"PUT", "/apps/" + e.app.Id + "/tool-rules", contracts.ToolRulesChange{}, []question{{"settings", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/strategy", contracts.StrategyChoice{}, []question{{"settings", "others"}}},
		{"POST", "/apps/" + e.app.Id + "/repositories", contracts.MoreRepositories{}, []question{{"settings", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/repositories/" + e.repo.Id, contracts.RepositoryChange{}, []question{{"settings", "others"}}},
		{"DELETE", "/apps/" + e.app.Id + "/repositories/" + e.repo.Id, nil, []question{{"settings", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/calls", contracts.CallsChange{}, []question{{"settings", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/repositories/" + e.repo.Id + "/test-environment", contracts.TestAddress{}, []question{{"settings", "others"}}},
		{"DELETE", "/apps/" + e.app.Id + "/repositories/" + e.repo.Id + "/test-environment", nil, []question{{"settings", "others"}}},
		{"POST", "/app-requests", contracts.AppRequest{}, nil},
		{"GET", "/apps/details", nil, []question{{"settings", "view"}}},
		{"PUT", "/apps/" + e.app.Id, contracts.AppChange{}, []question{{"settings", "others"}}},
		{"PUT", "/apps/" + e.app.Id + "/archived", contracts.ArchiveApp{}, []question{{"settings", "others"}}},
		{"POST", "/commands/take-over", contracts.TakeOverCommand{CommandId: id(), JobId: job.Id, Where: "folder"}, []question{{"code", "do"}}},
		{"GET", "/tickets/" + ticket.Id + "/conversation", nil, []question{{"tickets", "view"}}},
		{"POST", "/tickets/" + ticket.Id + "/messages", contracts.NewItemMessage{CommandId: id(), Text: "Go on", Kind: "instruction"}, []question{{"running", "others"}}},
		{"GET", "/releases", nil, []question{{"releases", "view"}}},
		{"GET", "/releases/" + release.Id, nil, []question{{"releases", "view"}}},
		{"PATCH", "/releases/" + release.Id, contracts.ReleaseChange{Revision: 99}, []question{{"releases", "others"}}},
		{"GET", "/releases/" + release.Id + "/history", nil, []question{{"releases", "view"}}},
		{"POST", "/commands/release-step", contracts.ReleaseStepCommand{CommandId: id(), ReleaseId: release.Id, Step: "released"}, []question{{"releases", "others"}}},
		{"GET", "/releases/" + release.Id + "/note", nil, []question{{"releases", "view"}}},
		{"POST", "/commands/word-note", contracts.WordNoteCommand{CommandId: id(), ReleaseId: release.Id}, []question{{"releases", "others"}}},
		{"GET", "/releases/" + release.Id + "/go-live", nil, []question{{"releases", "view"}}},
		{"POST", "/commands/mark-todo", contracts.MarkTodoCommand{CommandId: id(), ReleaseId: release.Id, Key: "legal", Answer: "done"}, []question{{"releases", "others"}}},
		{"POST", "/commands/merge-order", contracts.MergeOrderCommand{CommandId: id(), AppId: "none", TicketIds: []string{}}, []question{{"releases", "others"}}},
		{"GET", "/apps/" + e.app.Id + "/merge-queue", nil, []question{{"tickets", "view"}}},
		{"POST", "/releases", contracts.ReleaseNew{AppId: "none", Name: "2"}, []question{{"releases", "others"}}},
		{"GET", "/costs", nil, []question{{"costs", "view"}}},
		{"GET", "/activity", nil, nil},
		{"POST", "/activity/0/restore", contracts.RestoreSetting{}, nil},
		{"GET", "/costs/overview", nil, []question{{"costs", "view"}}},
		{"PUT", "/costs/limits", contracts.MonthLimit{}, []question{{"costs", "view"}, {"settings", "others"}}},
		{"GET", "/costs/request", nil, nil},
		{"DELETE", "/costs/request", nil, nil},
		{"GET", "/costs/estimate?firstStepIn=" + e.app.Id, nil, []question{{"costs", "view"}}},
		{"GET", "/costs/estimate?itemKind=ticket&itemId=" + ticket.Id, nil, []question{{"costs", "view"}}},
		{"PUT", "/apps/" + e.app.Id + "/decision-rules/what", contracts.DecisionRuleChange{Revision: 99, Roles: []contracts.Role{"lead"}, Rule: "one is enough"},
			[]question{{"people", "others"}}},
		{"POST", "/connections", contracts.ConnectCode{From: "/work"}, []question{{"apps", "do"}}},
		{"POST", "/connections/take", nil, nil},
		{"GET", "/connections/none", nil, nil},
		{"POST", "/connections/none", contracts.ConnectionStep{Do: "look"}, []question{{"apps", "do"}}},
		{"DELETE", "/connections/none", nil, nil},
		{"PUT", "/connections/none/report", contracts.ConnectionReport{Problem: ptr("no")}, nil},
		{"POST", "/apps", contracts.NewApp{Name: "New", Key: "NEW", Strategy: "mvp", ConnectionId: "none", Repositories: []contracts.ChosenRepository{}}, []question{{"apps", "do"}}},
		{"PUT", "/tools-here", contracts.ToolsReport{Tools: []contracts.ToolHere{}}, nil},
		{"GET", "/apps/" + e.app.Id + "/first-work", nil, []question{{"tickets", "view"}}},
		{"POST", "/apps/" + e.app.Id + "/first-work", choices("claude", "x"), []question{{"start", "do"}}},
		{"GET", "/apps/" + e.app.Id + "/map", nil, []question{{"apps", "do"}}},
		{"POST", "/apps/" + e.app.Id + "/map", contracts.KeepCodeMap{MessageId: "none", Answers: []contracts.AnsweredQuestion{}}, []question{{"apps", "do"}}},
		{"POST", "/people/invites", contracts.InvitePeople{Invites: []contracts.Invite{{Email: "kim@example.com", Role: "qa"}}}, []question{{"people", "others"}}},
		{"POST", "/apps/" + e.app.Id + "/map/read", contracts.ReadCode{CommandId: id()}, []question{{"apps", "do"}}},
		{"GET", "/repositories/" + e.repo.Id, nil, []question{{"tickets", "view"}}},
		{"PUT", "/access", box("costs", "owner", "off"), []question{{"people", "others"}}},
	} {
		for _, role := range sevenRoles {
			allowed := !slices.ContainsFunc(c.ask, func(q question) bool { return !may(role, q.feature, q.what) })
			// Who may decide a card may read it, without seeing the rest.
			if c.path == "/decisions/"+card.Id && role == "product" {
				allowed = true
			}
			got := e.as(role, c.method, c.path, c.body)
			if (got.status == 403) == allowed || got.status == 401 || got.status == 500 {
				t.Errorf("%s: %s %s gives %d %s", role, c.method, c.path, got.status, got.body)
			}
			if got.status == 403 && !strings.Contains(string(got.body), "Owner") {
				t.Errorf("%s %s does not name who may: %s", c.method, c.path, got.body)
			}
		}
	}
}

// View is enough for what the person owns.
func TestOwnWork(t *testing.T) {
	e := newTeam(t)
	mine, other := e.ticketOf("developer"), e.ticketOf("qa")
	title := "Better"
	change := func(ticket contracts.Ticket, c contracts.TicketChange) int {
		c.Revision = testkit.Get[contracts.Ticket](t, e.store, ticket.Id).Revision
		return e.as("developer", "PATCH", "/tickets/"+ticket.Id, c).status
	}
	if got := change(mine, contracts.TicketChange{Title: &title}); got != 200 {
		t.Error("the own ticket", got)
	}
	if got := change(other, contracts.TicketChange{Title: &title}); got != 403 {
		t.Error("the ticket of somebody else", got)
	}
	// Planning a release is not part of owning a ticket.
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "1"}), 201)
	if got := change(mine, contracts.TicketChange{ReleaseId: &release.Id}); got != 403 {
		t.Error("moved to a release", got)
	}
	// Nobody takes the ticket of somebody else by naming a new owner.
	if got := change(other, contracts.TicketChange{OwnerId: &mine.OwnerId}); got != 403 {
		t.Error("took over a ticket", got)
	}
	// Owning a ticket does not let agents work on it: that is a right of its own.
	if got := e.as("developer", "POST", "/commands/start", startCommand("ticket", mine.Id)); got.status != 403 {
		t.Error("start of the own ticket without the right", got.status, string(got.body))
	}
	if got := e.as("lead", "POST", "/commands/start", startCommand("ticket", mine.Id)); got.status != 200 {
		t.Error("start by a lead", got.status, string(got.body))
	}
	if got := e.as("developer", "POST", "/commands/pause", contracts.PauseCommand{CommandId: id(), ItemKind: "ticket", ItemId: mine.Id}); got.status != 200 {
		t.Error("pause of the own ticket", got.status, string(got.body))
	}
	// Ideas before they are split: only the own for a developer.
	own, hidden, built := e.ideaOf("developer", "discovery"), e.ideaOf("lead", "discovery"), e.ideaOf("lead", "in_build")
	var seen []string
	for _, idea := range want[[]contracts.Idea](t, e.as("developer", "GET", "/ideas", nil), 200) {
		seen = append(seen, idea.Id)
	}
	if !slices.Contains(seen, own.Id) || slices.Contains(seen, hidden.Id) || !slices.Contains(seen, built.Id) {
		t.Error(seen)
	}
	refused(t, e.as("developer", "POST", "/tickets", contracts.TicketNew{AppId: e.app.Id, Title: "x", Kind: "feature", IdeaId: &hidden.Id}), 403, "not_allowed")
}

func TestAloneMayEverything(t *testing.T) {
	e := newEnv(t)
	person := testkit.Get[contracts.Person](t, e.store, e.me.Id)
	person.Roles = []contracts.Role{"qa"}
	testkit.Save(t, e.store, &person)
	me := want[contracts.Me](t, e.send("GET", "/me", nil), 200)
	if !me.Alone || me.Person.Id != e.me.Id {
		t.Fatalf("%+v", me)
	}
	for _, path := range []string{"/costs", "/ideas", "/tickets", "/releases"} {
		if got := e.send("GET", path, nil); got.status != 200 {
			t.Error(path, got.status)
		}
	}
	// Somebody who only got an invitation has not joined yet.
	other := testkit.Person(t, e.store, "Two", "lead")
	other.Status = contracts.PersonStatusInvited
	testkit.Save(t, e.store, &other)
	if !want[contracts.Me](t, e.send("GET", "/me", nil), 200).Alone {
		t.Error("an invitation ends working alone")
	}
	other.Status = contracts.PersonStatusActive
	testkit.Save(t, e.store, &other)
	if want[contracts.Me](t, e.send("GET", "/me", nil), 200).Alone {
		t.Error("still alone with two")
	}
	refused(t, e.send("GET", "/costs", nil), 403, "not_allowed")
}

func TestChangeTheTable(t *testing.T) {
	e := newTeam(t)
	refused(t, e.change("lead", "costs", "qa", "view"), 403, "not_allowed")
	// Nobody but the Owner changes the column of the own role or of the Owner.
	refused(t, e.change("admin", "start", "admin", "on"), 403, "not_allowed")
	refused(t, e.change("admin", "costs", "owner", "off"), 400, "invalid")
	refused(t, e.change("owner", "costs", "qa", "edit"), 400, "invalid")
	want[contracts.AccessTable](t, e.change("owner", "costs", "admin", "off"), 200)
	refused(t, e.as("admin", "GET", "/costs", nil), 403, "not_allowed")

	table := want[contracts.AccessTable](t, e.change("admin", "ideas", "lead", "off"), 200)
	if table["ideas"]["lead"] != "off" || table["start"]["lead"] != "off" || table["ideas"]["qa"] != "view" {
		t.Error(table)
	}
	refused(t, e.as("lead", "GET", "/ideas", nil), 403, "not_allowed")
	if me := want[contracts.Me](t, e.as("lead", "GET", "/me", nil), 200); me.Alone || me.Access["ideas"]["lead"] != "off" {
		t.Errorf("%+v", me.Access)
	}
	want[contracts.AccessTable](t, e.change("admin", "start", "lead", "on"), 200)
	want[[]contracts.Idea](t, e.as("lead", "GET", "/ideas", nil), 200)

	// Only what differs is kept, and the history says what changed.
	org := testkit.List[contracts.Organisation](t, e.store)[0]
	if org.Access == nil || (*org.Access)["ideas"]["lead"] != "view" || (*org.Access)["ideas"]["qa"] != "" {
		t.Errorf("%+v", org.Access)
	}
	history, err := e.store.History("organisation", org.Id)
	if err != nil {
		t.Fatal(err)
	}
	last := history[len(history)-1]
	if last.Before == nil || *last.Before != "start for lead: off" || *last.After != "start for lead: on" || *last.Actor.Id != e.people["admin"].Id {
		t.Errorf("%+v", last)
	}
}

// Several boxes change together: all of them, or none.
func TestSeveralBoxesAtOnce(t *testing.T) {
	e := newTeam(t)
	put := func(role contracts.Role, changes ...contracts.AccessChange) response {
		return e.as(role, "PUT", "/access", contracts.AccessChanges{Changes: changes})
	}
	tableNow := func() contracts.AccessTable {
		return want[contracts.Me](t, e.as("owner", "GET", "/me", nil), 200).Access
	}
	before := tableNow()
	refused(t, put("owner"), 400, "invalid")
	costs := contracts.AccessChange{Feature: "costs", Role: "qa", Level: "view"}
	refused(t, put("owner", costs, contracts.AccessChange{Feature: "costs", Role: "lead", Level: "edit"}), 400, "invalid")
	refused(t, put("admin", costs, contracts.AccessChange{Feature: "start", Role: "admin", Level: "on"}), 403, "not_allowed")
	if !reflect.DeepEqual(tableNow(), before) {
		t.Error("a part of it was changed")
	}
	// Off takes what depends on it along. One step back restores all of it.
	want[contracts.AccessTable](t, put("owner", contracts.AccessChange{Feature: "ideas", Role: "lead", Level: "off"}), 200)
	back := want[contracts.AccessTable](t, put("owner",
		contracts.AccessChange{Feature: "ideas", Role: "lead", Level: "edit"},
		contracts.AccessChange{Feature: "early", Role: "lead", Level: "view"},
		contracts.AccessChange{Feature: "start", Role: "lead", Level: "on"}), 200)
	if !reflect.DeepEqual(back, before) {
		t.Error(back)
	}
	if org := testkit.List[contracts.Organisation](t, e.store)[0]; len(*org.Access) != 0 {
		t.Error(*org.Access)
	}
}

// Every box of the table takes every level it has, and the server follows.
func TestEveryBox(t *testing.T) {
	e := newTeam(t)
	boxes := 0
	for _, f := range e.service.Defaults().Access.Features {
		for _, role := range sevenRoles[1:] {
			boxes++
			for _, level := range f.Levels {
				want[contracts.AccessTable](t, e.change("owner", f.Key, role, level), 200)
				if got := want[contracts.Me](t, e.as(role, "GET", "/me", nil), 200).Access[string(f.Key)][string(role)]; got != level {
					t.Error(f.Key, role, level, got)
				}
			}
		}
	}
	if boxes != 114 {
		t.Error(boxes)
	}
}

// A decision keeps a role, and nobody but the Owner gives one to their own role.
func TestWhoDecidesIsChanged(t *testing.T) {
	e := newTeam(t)
	put := func(asker contracts.Role, roles ...contracts.Role) response {
		app := testkit.Get[contracts.App](t, e.store, e.app.Id)
		return e.as(asker, "PUT", "/apps/"+app.Id+"/decision-rules/plan_price",
			contracts.DecisionRuleChange{Revision: app.Revision, Roles: roles, Rule: "one is enough"})
	}
	refused(t, put("admin", "lead", "product", "admin"), 403, "not_allowed")
	refused(t, put("owner"), 400, "invalid")
	want[contracts.App](t, put("owner", "lead", "admin"), 200)
	refused(t, put("admin", "lead"), 403, "not_allowed")
	want[contracts.App](t, put("admin", "admin", "qa"), 200)
	list := want[[]contracts.AppShort](t, e.as("qa", "GET", "/apps", nil), 200)
	if app := testkit.Get[contracts.App](t, e.store, e.app.Id); list[0].Revision != app.Revision || len((*list[0].DecisionRules)["plan_price"].Roles) != 2 {
		t.Errorf("%+v", list[0])
	}
}

// An open window hears of a change of the table, and from then on gets nothing
// that the person may not see.
func TestAChangeWorksInAnOpenWindow(t *testing.T) {
	e := newTeam(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	idea, ticket := e.ideaOf("lead", "in_build"), e.ticketOf("developer")
	conn := e.dial(ctx, "", &websocket.DialOptions{Subprotocols: []string{"asmodeus", "bearer.qa"}})
	save := func() {
		stored := testkit.Get[contracts.Idea](t, e.store, idea.Id)
		testkit.Save(t, e.store, &stored)
	}
	save()
	if event := read(t, ctx, conn); event.Object != "idea" {
		t.Fatalf("%+v", event)
	}
	want[contracts.AccessTable](t, e.change("owner", "ideas", "qa", "off"), 200)
	if event := read(t, ctx, conn); event.Object != "organisation" {
		t.Fatalf("%+v", event)
	}
	save()
	// The next change that qa may see arrives, so the one of the idea was left
	// out. Only then may qa see ideas again: the server asks when it sends.
	seen := testkit.Get[contracts.Ticket](t, e.store, ticket.Id)
	testkit.Save(t, e.store, &seen)
	if event := read(t, ctx, conn); event.Object != "ticket" {
		t.Fatalf("%+v", event)
	}
	want[contracts.AccessTable](t, e.change("owner", "ideas", "qa", "view"), 200)
	if event := read(t, ctx, conn); event.Object != "organisation" {
		t.Fatalf("%+v", event)
	}
	save()
	if event := read(t, ctx, conn); event.Object != "idea" {
		t.Fatalf("%+v", event)
	}

	// Reading the events later leaves out the same, and says where to go on.
	want[contracts.AccessTable](t, e.change("owner", "ideas", "qa", "off"), 200)
	save()
	list := want[contracts.EventList](t, e.as("qa", "GET", "/events", nil), 200)
	if list.Last != list.Latest || slices.ContainsFunc(list.Events, func(v contracts.Event) bool { return v.Object == "idea" }) {
		t.Errorf("%d %d", list.Last, list.Latest)
	}

	// Somebody who was deactivated hears nothing more.
	gone := testkit.Get[contracts.Person](t, e.store, e.people["qa"].Id)
	gone.Status = contracts.PersonStatusDeactivated
	testkit.Save(t, e.store, &gone)
	for {
		if _, _, err := conn.Read(ctx); err != nil {
			if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
				t.Error(err)
			}
			break
		}
	}
}

// The computer of a person gets no work on something that is hidden from them.
func TestNoHiddenWork(t *testing.T) {
	e := newTeam(t)
	idea := e.idea("Secret plans")
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/start", startCommand("idea", idea.Id)), 200)
	if got := e.as("developer", "POST", "/jobs/take", takeCommand("theirs")); got.status != 204 {
		t.Fatal(got.status, string(got.body))
	}
	if got := e.as("lead", "POST", "/jobs/take", takeCommand("mine")); got.status != 200 {
		t.Fatal(got.status, string(got.body))
	}
}

func TestNamesForEverybody(t *testing.T) {
	e := newTeam(t)
	r := e.as("qa", "GET", "/people", nil)
	if people := want[[]contracts.PersonShort](t, r, 200); len(people) != 8 || strings.Contains(string(r.body), "email") {
		t.Error(string(r.body))
	}
	if apps := want[[]contracts.AppShort](t, e.as("qa", "GET", "/apps", nil), 200); len(apps) != 1 || apps[0].Key != e.app.Key {
		t.Error(apps)
	}
}

func TestCounts(t *testing.T) {
	e := newTeam(t)
	counts := func(role contracts.Role) contracts.Counts {
		t.Helper()
		return want[contracts.Counts](t, e.as(role, "GET", "/counts", nil), 200)
	}
	idea := e.ideaOf("owner", contracts.IdeaStateNew)
	first := testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product"})
	testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product", "lead"})
	for role, waiting := range map[contracts.Role]int{"product": 2, "lead": 1, "qa": 0, "owner": 0} {
		if got := counts(role).Decisions; got != waiting {
			t.Error(role, got)
		}
	}
	// Without anybody in the role, the Owners are asked.
	product := testkit.Get[contracts.Person](t, e.store, e.people["product"].Id)
	product.Status = contracts.PersonStatusDeactivated
	testkit.Save(t, e.store, &product)
	if got := counts("owner").Decisions; got != 1 {
		t.Error("nobody else may", got)
	}
	want[contracts.CommandAnswer](t, e.as("owner", "POST", "/commands/decide", seen(testkit.Get[contracts.Decision](t, e.store, first.Id))), 200)
	if got := counts("owner").Decisions; got != 0 {
		t.Error("decided", got)
	}

	want[contracts.CommandAnswer](t, e.send("POST", "/commands/start", startCommand("idea", idea.Id)), 200)
	if got := e.as("lead", "POST", "/jobs/take", takeCommand("mac")); got.status != 200 {
		t.Fatal(got.status, string(got.body))
	}
	if counts("lead").Agents != 1 || counts("admin").Agents != 0 {
		t.Error("agents", counts("lead"), counts("admin"))
	}
	e.offset.Store(int64(time.Hour))
	if got := counts("lead").Agents; got != 0 {
		t.Error("the computer is gone", got)
	}
}
