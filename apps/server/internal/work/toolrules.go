package work

import (
	"context"
	"reflect"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	mostToolRules   = 100
	longestToolRule = 200
)

// toolRules are the rules that hold in an app.
func (s *Service) toolRules(app contracts.App) contracts.ToolRules {
	if app.ToolRules != nil {
		return *app.ToolRules
	}
	usual := s.defaults.Tools
	var rules contracts.ToolRules
	rules.Internet = contracts.ToolRulesInternet(usual.Internet.Default)
	rules.ProtectedFiles = usual.ProtectedFiles
	rules.Commands.Run, rules.Commands.Ask, rules.Commands.Never = usual.Commands.Run, usual.Commands.Ask, usual.Commands.Never
	return rules
}

// ToolRules are what agents may reach and run in an app.
func (s *Service) ToolRules(appID string) (contracts.ToolRules, error) {
	app, err := store.Get[contracts.App](s.Store, appID)
	return s.toolRules(app), err
}

// SetToolRules sets them for the next step of every task: each step reads them
// anew.
func (s *Service) SetToolRules(ctx context.Context, person contracts.Person, appID string, body contracts.ToolRulesChange) (now contracts.ToolRules, err error) {
	now = body.After
	if err := s.checkToolRules(&now); err != nil {
		return now, err
	}
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		if !reflect.DeepEqual(toolParts(s.toolRules(app)), toolParts(body.Before)) {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody else changed these rules in the meantime. Look at them again.")
		}
		app.ToolRules = &now
		return st.save(&app)
	})
	return now, err
}

// checkToolRules cleans the lists, and refuses what would open a file that is
// always closed, close all files, or say two things about one command.
func (s *Service) checkToolRules(rules *contracts.ToolRules) error {
	off := orNone(rules.ToolsOff)
	lists := []*[]string{&rules.ProtectedFiles, &rules.Commands.Run, &rules.Commands.Ask, &rules.Commands.Never, &off}
	for _, list := range lists {
		clean := []string{}
		for _, one := range *list {
			one = strings.Join(strings.Fields(one), " ")
			if one == "" || len(one) > longestToolRule || cover(one) != one {
				return invalid("A pattern or a command is empty, too long, or holds a secret.")
			}
			if !slices.Contains(clean, one) {
				clean = append(clean, one)
			}
		}
		if len(clean) > mostToolRules {
			return invalid("A list has at most 100 lines.")
		}
		*list = clean
	}
	for _, always := range s.defaults.Tools.ProtectedFiles {
		if !slices.Contains(rules.ProtectedFiles, always) {
			return invalid(always + " is always protected.")
		}
	}
	for _, pattern := range rules.ProtectedFiles {
		if strings.Trim(pattern, "*/. ") == "" {
			return invalid("“" + pattern + "” would close every file.")
		}
	}
	for _, one := range rules.Commands.Run {
		if slices.Contains(rules.Commands.Ask, one) {
			return invalid("“" + one + "” cannot run without asking and ask first.")
		}
	}
	for _, name := range off {
		if !slices.ContainsFunc(s.defaults.Agents.Tools, func(t contracts.ToolDefault) bool {
			return t.Name == name && t.Connected && t.Default == contracts.ToolDefaultDefaultOn
		}) {
			return invalid("“" + name + "” cannot be turned off.")
		}
	}
	rules.ToolsOff = nil
	if len(off) > 0 {
		rules.ToolsOff = &off
	}
	return nil
}

// toolPart is one of the rules, for the list of changes.
type toolPart struct {
	name  string
	value any
}

func toolParts(rules contracts.ToolRules) []toolPart {
	list := func(all []string) []string { return append([]string{}, all...) }
	return []toolPart{
		{"internet", string(rules.Internet)},
		{"protectedFiles", list(rules.ProtectedFiles)},
		{"run", list(rules.Commands.Run)},
		{"ask", list(rules.Commands.Ask)},
		{"never", list(rules.Commands.Never)},
		{"toolsOff", list(orNone(rules.ToolsOff))},
	}
}

// restoreToolRules sets one of the rules back and leaves the others.
func (s *Service) restoreToolRules(ctx context.Context, person contracts.Person, appID string, change contracts.SettingChange) error {
	now, err := s.ToolRules(appID)
	if err != nil {
		return err
	}
	after := now
	if text(change.Part) == "internet" {
		internet, err := before[contracts.ToolRulesInternet](change)
		if err != nil {
			return err
		}
		after.Internet = internet
	} else {
		old, err := before[[]string](change)
		if err != nil {
			return err
		}
		switch text(change.Part) {
		case "protectedFiles":
			after.ProtectedFiles = old
		case "run":
			after.Commands.Run = old
		case "ask":
			after.Commands.Ask = old
		case "never":
			after.Commands.Never = old
		case "toolsOff":
			after.ToolsOff = &old
		default:
			return store.ErrNotFound
		}
	}
	_, err = s.SetToolRules(ctx, person, appID, contracts.ToolRulesChange{Before: now, After: after})
	return err
}
