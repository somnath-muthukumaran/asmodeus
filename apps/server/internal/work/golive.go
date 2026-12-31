package work

import (
	"context"
	"regexp"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// The app stops at “Ready to release”. What comes after it is done by a person,
// often for the first time. So each step says why, and what to do.

var (
	paymentNames = regexp.MustCompile(`(?i)(^|_)pay|stripe|paypal|payment|adyen|mollie|paddle|braintree|razorpay|klarna`)
	emailNames   = regexp.MustCompile(`(?i)smtp|e?mail|resend|sendgrid|postmark`)
)

type liveStep struct {
	title, why string
	how        []string
}

var liveSteps = map[contracts.GoLiveKey]liveStep{
	contracts.GoLiveKeyHosting: {
		"Choose where the app runs",
		"Others can only use it when it runs on a computer that is always on. A hosting service rents you one.",
		[]string{
			"Choose a hosting service that can run your app. Ask in a chat of this app: “Which hosting fits this app, and what does it cost?”",
			"Create an account there that belongs to you or your company, and turn on sign-in with a second step.",
			"Set a limit for the cost, if the service has one.",
			"Connect it to your code, and choose the version that is shown on this page.",
		},
	},
	contracts.GoLiveKeyHandingOut: {
		"Decide how people get it",
		"It does not open in a browser, so people need a way to install it or to use it in their own work.",
		[]string{
			"Decide who gets it: only your own people, or everybody.",
			"Choose the place, for example a page with downloads or a package service.",
			"Write down in a few lines how to install it, and how to get a newer version.",
			"Try these lines on a computer that never had the app.",
		},
	},
	contracts.GoLiveKeyAddress: {
		"Get an address, and make it safe",
		"People find the app under a name such as example.com. With https nobody can read along on the way.",
		[]string{
			"Buy the name from a domain service, or take a part of one that you have.",
			"Enter the name at your hosting service. It shows you what to enter at the domain service.",
			"Wait until it works. This can take some hours.",
			"Open the address on your phone, without your own Wi-Fi. It has to begin with https and show no warning.",
		},
	},
	contracts.GoLiveKeyLiveKeys: {
		"Enter the real settings and keys",
		"On this computer the app works with test keys. The real ones are entered at your hosting service, and nowhere else.",
		[]string{
			"Get a new, real key from each service that the app uses. Never take the test key along.",
			"Enter each setting at your hosting service, where it asks for “environment variables” or “secrets”.",
			"Never put a real key into the code, a chat or an email.",
			"Write down who can get at the keys, and how one is exchanged when it gets lost.",
		},
	},
	contracts.GoLiveKeyBackups: {
		"Turn on backups, and get one back",
		"If the data is lost, the app cannot bring it back. A backup that nobody has tried is only a hope.",
		[]string{
			"Turn on a daily backup of the database at your hosting service.",
			"Decide how long the backups are kept. 30 days is a good start.",
			"Bring one backup back into an empty database, and look whether the data is there.",
		},
	},
	contracts.GoLiveKeyMonitoring: {
		"Get a message when it is down",
		"Otherwise the first to notice is somebody who wanted to use it.",
		[]string{
			"Choose a service that opens your address every few minutes.",
			"Let it write to a place that somebody really sees, such as a phone.",
			"Turn the app off for a moment, and check that the message comes.",
			"Find out where the hosting service shows the errors of the app.",
		},
	},
	contracts.GoLiveKeyLegal: {
		"Put up the legal pages",
		"In many countries you have to say who you are, what you do with data, and under which terms people use or buy something.",
		[]string{
			"Write down which data the app keeps, why, for how long, and which services get it.",
			"Find out what your country asks for: often a privacy page, terms, and who is behind the app.",
			"Let somebody check it who knows the law. An agent can write a draft, and cannot give you advice.",
			"Link the pages where everybody finds them, also without signing in.",
		},
	},
	contracts.GoLiveKeyOnCall: {
		"Say who is called first",
		"When something breaks, one person has to know that it is their turn.",
		[]string{
			"Choose the person, and somebody for the days when they are away.",
			"Give them the way into the hosting service and to the messages.",
			"Agree what they do first: look, tell the others, go back to the version before.",
		},
	},
	contracts.GoLiveKeyPayment: {
		"Make one real payment",
		"Test payments do not show whether real money arrives. A person does this, never an agent.",
		[]string{
			"Open the app under its real address, as somebody who buys.",
			"Buy the cheapest thing with your own card.",
			"Look at the payment service: the money and the right amount are there.",
			"Look at the app: it knows that it was paid.",
			"Pay it back, and look that this arrives too.",
		},
	},
	contracts.GoLiveKeyEmail: {
		"Send one real email",
		"While you tried the app, no email left this computer. Now it has to arrive, and not in the spam folder.",
		[]string{
			"At your email service, confirm the name that your emails come from.",
			"Do something in the app under its real address that sends an email to you.",
			"Look in the inbox of two different email services, and in the spam folder.",
			"Open each link in the email. It has to lead to the real address.",
		},
	},
}

// settingsOf are the names of everything that somebody has to fill in.
func settingsOf(app contracts.App) (names []string, opens, database bool) {
	names = []string{}
	add := func(name string) {
		if name != "" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	if app.RunRecipe == nil {
		// Nothing is known yet, and most apps open in a browser.
		return names, true, true
	}
	for _, part := range app.RunRecipe.Parts {
		opens = opens || part.Kind == contracts.RunKindOpens
		for _, name := range part.Settings {
			add(name)
		}
		if part.Database != nil {
			database = true
			add(part.Database.Setting)
		}
		if part.Needs != nil {
			for _, need := range *part.Needs {
				add(need.Setting)
			}
		}
	}
	return names, opens, database
}

func liveKeysOf(app contracts.App) []contracts.GoLiveKey {
	names, opens, database := settingsOf(app)
	has := func(like *regexp.Regexp) bool { return slices.ContainsFunc(names, like.MatchString) }
	keys := []contracts.GoLiveKey{contracts.GoLiveKeyHandingOut}
	if opens {
		keys = []contracts.GoLiveKey{contracts.GoLiveKeyHosting, contracts.GoLiveKeyAddress}
	}
	if opens || len(names) > 0 {
		keys = append(keys, contracts.GoLiveKeyLiveKeys)
	}
	if database {
		keys = append(keys, contracts.GoLiveKeyBackups)
	}
	if opens {
		keys = append(keys, contracts.GoLiveKeyMonitoring)
	}
	keys = append(keys, contracts.GoLiveKeyLegal, contracts.GoLiveKeyOnCall)
	// The last test. An app may take money in a way that no name tells, so
	// a person says when one of them is not needed.
	if opens || has(paymentNames) {
		keys = append(keys, contracts.GoLiveKeyPayment)
	}
	if opens || has(emailNames) {
		keys = append(keys, contracts.GoLiveKeyEmail)
	}
	return keys
}

// GoLive lists what a person has to do before people can use the app.
func (s *Service) GoLive(releaseID string) (list contracts.GoLive, err error) {
	release, err := store.Get[contracts.Release](s.Store, releaseID)
	if err != nil {
		return list, err
	}
	app, err := store.Get[contracts.App](s.Store, release.AppId)
	if err != nil {
		return list, err
	}
	names, _, _ := settingsOf(app)
	list.Steps = []contracts.GoLiveStep{}
	for _, key := range liveKeysOf(app) {
		about := []string{}
		for _, name := range names {
			if key == contracts.GoLiveKeyLiveKeys || key == contracts.GoLiveKeyPayment && paymentNames.MatchString(name) ||
				key == contracts.GoLiveKeyEmail && emailNames.MatchString(name) {
				about = append(about, name)
			}
		}
		words := liveSteps[key]
		step := contracts.GoLiveStep{Key: key, Title: words.title, Why: words.why, How: words.how, Settings: about, State: contracts.GoLiveStateOpen}
		if mark := markOf(app, key); mark != nil {
			added := slices.DeleteFunc(slices.Clone(about), func(name string) bool { return slices.Contains(mark.Settings, name) })
			gone := false
			if mark.PersonId != nil {
				person, err := store.Get[contracts.Person](s.Store, *mark.PersonId)
				if err != nil {
					return list, err
				}
				gone = person.Status == contracts.PersonStatusDeactivated
			}
			switch {
			case len(added) > 0:
				step.AddedSince = &added
			case !gone:
				step.State, step.PersonId, step.ById, step.At = mark.State, mark.PersonId, &mark.ById, &mark.At
			}
		}
		list.Steps = append(list.Steps, step)
	}
	return list, nil
}

func markOf(app contracts.App, key contracts.GoLiveKey) *contracts.GoLiveMark {
	if app.GoLive == nil {
		return nil
	}
	for _, one := range *app.GoLive {
		if one.Key == key {
			return &one
		}
	}
	return nil
}

// MarkTodo keeps what a person says about one of these steps. The app checks
// nothing here, because it cannot see it.
func (s *Service) MarkTodo(ctx context.Context, person contracts.Person, cmd contracts.MarkTodoCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameMarkTodo, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		release, err := store.Get[contracts.Release](st, cmd.ReleaseId)
		if err != nil {
			return none, err
		}
		if release.State != contracts.ReleaseStateReadyToRelease && release.State != contracts.ReleaseStateReleased {
			return none, refuse(contracts.ErrorCodeWrongStep, "This comes after “Ready to release”.")
		}
		app, err := store.Get[contracts.App](st, release.AppId)
		if err != nil {
			return none, err
		}
		if !cmd.Answer.Valid() || !slices.Contains(liveKeysOf(app), cmd.Key) {
			return none, invalid("This is not a step of this app.")
		}
		onCall := cmd.Key == contracts.GoLiveKeyOnCall && cmd.Answer == contracts.GoLiveStateDone
		if onCall != (cmd.PersonId != nil) {
			return none, invalid("Choose who is called first.")
		}
		if onCall {
			one, err := store.Get[contracts.Person](st, *cmd.PersonId)
			if err != nil {
				return none, err
			}
			if one.Status != contracts.PersonStatusActive {
				return none, invalid("Choose somebody who works here.")
			}
		}
		marks := []contracts.GoLiveMark{}
		if app.GoLive != nil {
			marks = slices.DeleteFunc(slices.Clone(*app.GoLive), func(m contracts.GoLiveMark) bool { return m.Key == cmd.Key })
		}
		if cmd.Answer != contracts.GoLiveStateOpen {
			names, _, _ := settingsOf(app)
			marks = append(marks, contracts.GoLiveMark{
				Key: cmd.Key, State: cmd.Answer, ById: person.Id, At: st.Now().UTC(), Settings: names, PersonId: cmd.PersonId,
			})
		}
		app.GoLive = &marks
		err = st.save(&app)
		return contracts.CommandAnswer{Effect: contracts.EffectDone, Object: contracts.ObjectKindApp, Id: app.Id, Revision: app.Revision}, err
	})
}
