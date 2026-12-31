package work

import (
	"context"
	"maps"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// mostlyKey is where a person's settings keep what they mostly do.
const mostlyKey = "mostly"

// NameOrganisation makes the organisation of this server, or gives it another
// name. What the person mostly does is theirs alone, so nobody has to allow it.
func (s *Service) NameOrganisation(ctx context.Context, person contracts.Person, body contracts.OrganisationSetup) error {
	name := strings.Join(strings.Fields(body.Name), " ")
	if name == "" {
		return invalid("The organisation needs a name.")
	}
	if len([]rune(name)) > 80 {
		return invalid("The name may have 80 signs at most.")
	}
	if body.Mostly != nil && !body.Mostly.Valid() {
		return invalid("Choose what you mostly do from the list.")
	}
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		org, found, err := organisation(st)
		if err != nil {
			return err
		}
		if !found || org.Name != name {
			who, err := st.asker()
			if err != nil {
				return err
			}
			if err := who.Need(contracts.FeatureSettings, contracts.LevelEdit, false); err != nil {
				return err
			}
			if err := st.nameOrganisation(org, found, name, body.TimeZone); err != nil {
				return err
			}
		}
		if body.Mostly == nil {
			return nil
		}
		now, err := store.Get[contracts.Person](st, person.Id)
		if err != nil {
			return err
		}
		settings := map[string]any{}
		if now.Settings != nil {
			settings = maps.Clone(*now.Settings)
		}
		if settings[mostlyKey] == string(*body.Mostly) {
			return nil
		}
		settings[mostlyKey] = string(*body.Mostly)
		now.Settings = &settings
		return st.save(&now)
	})
}

func (s *step) nameOrganisation(org contracts.Organisation, found bool, name string, zone *string) error {
	before := org.Name
	org.Name, org.ShortName = name, lettersOf(name)
	if found {
		return s.change(store.Change{Object: &org, Before: before, After: name})
	}
	org.OwnerIds, org.Currency, org.TimeZone = []string{s.person.Id}, "USD", "UTC"
	org.Week, org.LogTime, org.DocsPlace = "Monday to Friday", "90 days", "In the repository of each app"
	org.Storage = contracts.OrganisationStorageLocal
	if zone != nil {
		// Local is that of the server, not of the person.
		if _, err := time.LoadLocation(*zone); err == nil && *zone != "" && *zone != "Local" {
			org.TimeZone = *zone
		}
	}
	return s.change(store.Change{Object: &org, After: name})
}

// lettersOf is the short name: AW for Acme Works, NO for Northwind.
func lettersOf(name string) string {
	letters := []rune{}
	words := strings.Fields(name)
	for _, word := range words {
		for _, sign := range word {
			if unicode.IsLetter(sign) || unicode.IsDigit(sign) {
				letters = append(letters, sign)
				if len(words) > 1 {
					break
				}
			}
			if len(letters) == 2 {
				break
			}
		}
		if len(letters) == 2 {
			break
		}
	}
	if len(letters) == 0 {
		letters = []rune(name)[:1]
	}
	return strings.ToUpper(string(letters))
}

const (
	// takenWithin is how long a check waits for the runner, and doneWithin how
	// long the runner may take. Its tiny task alone may take a minute and a half.
	takenWithin = 30 * time.Second
	doneWithin  = 4 * time.Minute

	noRunnerText = "Asmodeus does not reach the part of it that starts coding tools. Close the app and open it again."
	tooLongText  = "It did not answer in time."
)

// toolCheck is what is known of one tool of a person. It is found out anew each
// time the server starts, so it is not kept anywhere else.
type toolCheck struct {
	contracts.ToolCheck
	asked, taken time.Time
}

func (s *Service) toolKeys() []string {
	keys := []string{}
	for _, one := range s.defaults.Providers.Providers {
		keys = append(keys, one.Key)
	}
	return keys
}

// ToolChecks lists what is known of the tools of a person.
func (s *Service) ToolChecks(person contracts.Person) contracts.ToolChecks {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.toolChecks(person.Id)
}

func (s *Service) toolChecks(person string) contracts.ToolChecks {
	list := contracts.ToolChecks{Tools: []contracts.ToolCheck{}}
	for _, key := range s.toolKeys() {
		one, known := s.checks[person][key]
		if !known {
			continue
		}
		if late := s.lateCheck(one); late != "" {
			one.ToolCheck = contracts.ToolCheck{Tool: key, State: contracts.ToolCheckStateFailed, Reason: &late}
		}
		list.Tools = append(list.Tools, one.ToolCheck)
	}
	return list
}

func (s *Service) lateCheck(one toolCheck) string {
	switch now := s.Now(); {
	case one.State != contracts.ToolCheckStateChecking:
		return ""
	case one.taken.IsZero() && now.Sub(one.asked) > takenWithin:
		return noRunnerText
	case !one.taken.IsZero() && now.Sub(one.taken) > doneWithin:
		return tooLongText
	}
	return ""
}

// CheckTools asks the runner of a person to look for tools.
func (s *Service) CheckTools(person contracts.Person, body contracts.CheckTools) (contracts.ToolChecks, error) {
	known := s.toolKeys()
	wanted := known
	if body.Tools != nil {
		wanted = *body.Tools
	}
	for _, key := range wanted {
		if !slices.Contains(known, key) {
			return contracts.ToolChecks{}, invalid("This coding tool is not known.")
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.checks[person.Id] == nil {
		s.checks[person.Id] = map[string]toolCheck{}
	}
	for _, key := range wanted {
		before := s.checks[person.Id][key]
		if before.State == contracts.ToolCheckStateChecking && s.lateCheck(before) == "" {
			continue
		}
		s.checks[person.Id][key] = toolCheck{
			ToolCheck: contracts.ToolCheck{Tool: key, State: contracts.ToolCheckStateChecking}, asked: s.Now(),
		}
	}
	return s.toolChecks(person.Id), nil
}

// TakeToolChecks gives the runner of a person what they asked for, once.
func (s *Service) TakeToolChecks(person contracts.Person) contracts.ToolsToCheck {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := contracts.ToolsToCheck{Tools: []string{}}
	for _, key := range s.toolKeys() {
		one, known := s.checks[person.Id][key]
		if known && one.State == contracts.ToolCheckStateChecking && one.taken.IsZero() {
			one.taken = s.Now()
			s.checks[person.Id][key] = one
			list.Tools = append(list.Tools, key)
		}
	}
	return list
}

// ReportToolCheck keeps what the runner found out about a tool of its person.
func (s *Service) ReportToolCheck(ctx context.Context, person contracts.Person, tool string, body contracts.ToolCheckResult) (contracts.ToolChecks, error) {
	if !body.Found.Valid() {
		return contracts.ToolChecks{}, invalid("This is not something that a check can find.")
	}
	list, err := s.reportToolCheck(person, tool, body)
	if err != nil {
		return list, err
	}
	return list, s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		now, err := store.Get[contracts.Person](st, person.Id)
		if err != nil || !connect(&now, tool, foundState[body.Found], s.Now().UTC()) {
			return err
		}
		return st.save(&now)
	})
}

func (s *Service) reportToolCheck(person contracts.Person, tool string, body contracts.ToolCheckResult) (contracts.ToolChecks, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	one, known := s.checks[person.Id][tool]
	if !known {
		return contracts.ToolChecks{}, refuse(contracts.ErrorCodeNotFound, "Nobody asked for this check.")
	}
	text := func(value *string) *string {
		if value == nil {
			return nil
		}
		return optionalText(short(cover(*value), 300))
	}
	one.ToolCheck = contracts.ToolCheck{
		Tool: tool, State: contracts.ToolCheckState(body.Found), Version: text(body.Version),
		Models: body.Models, Commands: body.Commands, Reason: text(body.Reason), Why: text(body.Why),
	}
	s.checks[person.Id][tool] = one
	return s.toolChecks(person.Id), nil
}
