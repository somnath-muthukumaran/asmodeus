package work

import (
	"context"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// usualStrategy is what new apps start in until a person chooses another one.
const usualStrategy = "production"

// builtInStrategies are in the order in which they are shown, the most careful
// one first.
var builtInStrategies = []string{usualStrategy, "mvp", "prototype", "spike"}

// kept are the strategies of the organisation that are not as they come.
func kept(r store.Reader) ([]contracts.KeptStrategy, contracts.Organisation, error) {
	org, _, err := organisation(r)
	if err != nil || org.Strategies == nil {
		return nil, org, err
	}
	return *org.Strategies, org, nil
}

// strategyAt finds one by its key, as the organisation has set it.
func (s *Service) strategyAt(r store.Reader, key string) (contracts.Strategy, bool, error) {
	own, _, err := kept(r)
	if err != nil {
		return contracts.Strategy{}, false, err
	}
	if i := slices.IndexFunc(own, func(k contracts.KeptStrategy) bool { return k.Key == key }); i >= 0 {
		return own[i].Strategy, true, nil
	}
	found, ok := s.defaults.Strategies.Strategies[key]
	return found, ok, nil
}

// checkStrategy refuses a key that no strategy has.
func (s *Service) checkStrategy(r store.Reader, key string) error {
	_, ok, err := s.strategyAt(r, key)
	if err == nil && !ok {
		err = invalid(noStrategyText)
	}
	return err
}

// Strategies are all that an app can follow. Which apps follow them is only for
// those who may see the settings.
func (s *Service) Strategies(withApps bool) (contracts.StrategyList, error) {
	return s.strategies(s.Store, withApps)
}

func (s *Service) strategies(r store.Reader, withApps bool) (contracts.StrategyList, error) {
	list := contracts.StrategyList{DefaultKey: usualStrategy, Strategies: []contracts.StrategyRow{}}
	own, org, err := kept(r)
	if err != nil {
		return list, err
	}
	if org.DefaultStrategy != nil {
		list.DefaultKey, list.DefaultChosen = *org.DefaultStrategy, true
	}
	for _, key := range builtInStrategies {
		list.Strategies = append(list.Strategies, contracts.StrategyRow{Key: key, Base: key, Strategy: s.defaults.Strategies.Strategies[key]})
	}
	for _, one := range own {
		row := contracts.StrategyRow{Key: one.Key, Base: one.Base, MadeBy: one.MadeBy, Strategy: one.Strategy}
		if i := slices.Index(builtInStrategies, one.Key); i >= 0 {
			row.Edited = true
			list.Strategies[i] = row
			continue
		}
		list.Strategies = append(list.Strategies, row)
	}
	if !withApps {
		return list, nil
	}
	apps, err := store.List[contracts.App](r, store.Of{})
	for i := range list.Strategies {
		type follows = struct {
			Id   string `json:"id"`
			Name string `json:"name"`
		}
		these := []follows{}
		for _, app := range apps {
			if app.Strategy == list.Strategies[i].Key && !app.Archived {
				these = append(these, follows{app.Id, app.Name})
			}
		}
		list.Strategies[i].Apps = &these
	}
	return list, err
}

// setStrategies changes what the organisation keeps, and answers with all.
func (s *Service) setStrategies(ctx context.Context, person contracts.Person,
	change func(st *step, org *contracts.Organisation, own []contracts.KeptStrategy) ([]contracts.KeptStrategy, error)) (contracts.StrategyList, error) {
	var list contracts.StrategyList
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		own, org, err := kept(st)
		if err == nil && org.Id == "" {
			err = store.ErrNotFound
		}
		if err != nil {
			return err
		}
		own, err = change(st, &org, slices.Clone(own))
		if err != nil {
			return err
		}
		org.Strategies = &own
		if err := st.save(&org); err != nil {
			return err
		}
		list, err = s.strategies(st, true)
		return err
	})
	return list, err
}

func (s *Service) CopyStrategy(ctx context.Context, person contracts.Person, body contracts.StrategyCopy) (contracts.StrategyList, error) {
	return s.setStrategies(ctx, person, func(st *step, _ *contracts.Organisation, own []contracts.KeptStrategy) ([]contracts.KeptStrategy, error) {
		all, err := s.strategies(st, false)
		if err != nil {
			return nil, err
		}
		taken := map[string]bool{}
		var from *contracts.StrategyRow
		for i, row := range all.Strategies {
			taken[row.Key] = true
			if row.Key == body.CopyOf {
				from = &all.Strategies[i]
			}
		}
		if from == nil {
			return nil, invalid(noStrategyText)
		}
		n := 1
		for taken["own-"+strconv.Itoa(n)] {
			n++
		}
		made := contracts.KeptStrategy{Key: "own-" + strconv.Itoa(n), Base: from.Base, MadeBy: &person.Id, Strategy: from.Strategy}
		made.Strategy.Name, made.Strategy.Custom = body.Name, true
		return keep(all, own, made)
	})
}

// keep checks a strategy and puts it among the kept ones.
func keep(all contracts.StrategyList, own []contracts.KeptStrategy, one contracts.KeptStrategy) ([]contracts.KeptStrategy, error) {
	one.Strategy.Name = strings.Join(strings.Fields(one.Strategy.Name), " ")
	if _, why := contracts.StrategyProblem(one.Strategy); why != "" {
		return nil, invalid(why)
	}
	for _, row := range all.Strategies {
		if row.Key != one.Key && strings.EqualFold(row.Strategy.Name, one.Strategy.Name) {
			return nil, invalid("Another strategy has this name.")
		}
	}
	if i := slices.IndexFunc(own, func(k contracts.KeptStrategy) bool { return k.Key == one.Key }); i >= 0 {
		own[i] = one
		return own, nil
	}
	return append(own, one), nil
}

func without(own []contracts.KeptStrategy, key string) []contracts.KeptStrategy {
	return slices.DeleteFunc(own, func(k contracts.KeptStrategy) bool { return k.Key == key })
}

func (s *Service) ChangeStrategy(ctx context.Context, person contracts.Person, key string, body contracts.Strategy) (contracts.StrategyList, error) {
	return s.setStrategies(ctx, person, func(st *step, _ *contracts.Organisation, own []contracts.KeptStrategy) ([]contracts.KeptStrategy, error) {
		all, err := s.strategies(st, false)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(all.Strategies, func(row contracts.StrategyRow) bool { return row.Key == key })
		if i < 0 {
			return nil, store.ErrNotFound
		}
		row := all.Strategies[i]
		first, builtIn := s.defaults.Strategies.Strategies[key]
		// What the app says about a strategy is not for the person to set, and a
		// built-in one keeps its name.
		body.Custom, body.For, body.About = row.Strategy.Custom, row.Strategy.For, row.Strategy.About
		if builtIn {
			body.Name = first.Name
			if reflect.DeepEqual(body, first) {
				return without(own, key), nil
			}
		}
		return keep(all, own, contracts.KeptStrategy{Key: key, Base: row.Base, MadeBy: row.MadeBy, Strategy: body})
	})
}

func (s *Service) ResetStrategy(ctx context.Context, person contracts.Person, key string) (contracts.StrategyList, error) {
	return s.setStrategies(ctx, person, func(st *step, _ *contracts.Organisation, own []contracts.KeptStrategy) ([]contracts.KeptStrategy, error) {
		if slices.Contains(builtInStrategies, key) {
			return without(own, key), nil
		}
		if _, ok, err := s.strategyAt(st, key); err != nil || !ok {
			return nil, orNotFound(err)
		}
		return nil, refuse(contracts.ErrorCodeWrongStep, "Only a built-in strategy has a first form.")
	})
}

func orNotFound(err error) error {
	if err == nil {
		return store.ErrNotFound
	}
	return err
}

func (s *Service) DeleteStrategy(ctx context.Context, person contracts.Person, key string) (contracts.StrategyList, error) {
	return s.setStrategies(ctx, person, func(st *step, org *contracts.Organisation, own []contracts.KeptStrategy) ([]contracts.KeptStrategy, error) {
		found, ok, err := s.strategyAt(st, key)
		if err != nil || !ok {
			return nil, orNotFound(err)
		}
		if slices.Contains(builtInStrategies, key) {
			return nil, refuse(contracts.ErrorCodeWrongStep, "A built-in strategy cannot be deleted.")
		}
		if text(org.DefaultStrategy) == key {
			return nil, refuse(contracts.ErrorCodeWrongStep, found.Name+" is the default for new apps. Make another strategy the default first.")
		}
		apps, err := store.List[contracts.App](st, store.Of{})
		if err != nil {
			return nil, err
		}
		var names []string
		for _, app := range apps {
			if app.Strategy == key {
				names = append(names, app.Name)
			}
		}
		if len(names) > 0 {
			return nil, refuse(contracts.ErrorCodeWrongStep, "Move "+strings.Join(names, " and ")+" to another strategy first. A strategy an app follows cannot be deleted.")
		}
		ideas, err := store.List[contracts.Idea](st, store.Of{})
		for _, idea := range ideas {
			if idea.Promotes != nil && idea.Promotes.Strategy == key {
				return nil, refuse(contracts.ErrorCodeWrongStep, idea.Number+" goes on with this strategy, so it has to stay.")
			}
		}
		return without(own, key), err
	})
}

func (s *Service) SetDefaultStrategy(ctx context.Context, person contracts.Person, key string) (contracts.StrategyList, error) {
	return s.setStrategies(ctx, person, func(st *step, org *contracts.Organisation, own []contracts.KeptStrategy) ([]contracts.KeptStrategy, error) {
		if err := s.checkStrategy(st, key); err != nil {
			return nil, err
		}
		org.DefaultStrategy = &key
		return own, nil
	})
}

// MoveApp lets an app follow another strategy. Work that was started keeps what
// it began with, because each run holds its own copy.
func (s *Service) MoveApp(ctx context.Context, person contracts.Person, appID, key string) (contracts.StrategyList, error) {
	var list contracts.StrategyList
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if err := s.checkStrategy(st, key); err != nil {
			return err
		}
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return refuse(contracts.ErrorCodeWrongStep, "This app is no longer in use.")
		}
		if app.Strategy != key {
			app.Strategy = key
			if err := st.save(&app); err != nil {
				return err
			}
		}
		list, err = s.strategies(st, true)
		return err
	})
	return list, err
}
