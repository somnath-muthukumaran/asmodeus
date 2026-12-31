package identity

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// linkLives is how long a link works.
	linkLives = 15 * time.Minute
	// linksAtOnce is how many links go to one address in that time.
	linksAtOnce = 5
	// rememberedFor is how long a link can still be told to be used or too old.
	rememberedFor = 24 * time.Hour
)

// Identity signs people in.
type Identity struct {
	work     *work.Service
	settings *Settings
	http     *http.Client
	// send sends an email. Tests put their own here.
	send func(to, subject, text string) error
	// The addresses of GitHub.
	github, githubAPI string
}

// New makes the sign-in of a server. Without settings nobody can sign in.
func New(service *work.Service, settings *Settings) *Identity {
	i := &Identity{work: service, settings: settings, github: "https://github.com", githubAPI: "https://api.github.com",
		http: &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
			// A secret is never sent on to somewhere else.
			return http.ErrUseLastResponse
		}}}
	if settings != nil && settings.Mail != nil {
		i.send = settings.Mail.Send
	}
	return i
}

func refuse(code contracts.ErrorCode, message string) error {
	return &contracts.Refusal{Code: code, Message: message}
}

func invalid(message string) error { return refuse(contracts.ErrorCodeInvalid, message) }

func over(message string) error { return refuse(contracts.ErrorCodeLinkOver, message) }

const (
	usedText    = "This link was used already. Ask for a new one."
	oldText     = "This link is older than 15 minutes. Ask for a new one."
	unknownText = "This link does not work. Ask for a new one."
	otherText   = "Open the link on the computer where you asked for it, or ask for a new one here."
)

// Ways says how people sign in here.
func (i *Identity) Ways() (contracts.SignInWays, error) {
	ways := contracts.SignInWays{Ways: []contracts.SignInWay{}}
	var err error
	if ways.Days, err = work.SignedInDays(i.work.Store); err != nil || i.settings == nil {
		return ways, err
	}
	if i.settings.GitHub != nil {
		ways.Ways = append(ways.Ways, contracts.SignInWayGithub)
	}
	if c := i.settings.Company; c != nil {
		ways.Ways = append(ways.Ways, contracts.SignInWayCompany)
		ways.Company = &contracts.CompanySignIn{Name: c.Name, Domains: c.Domains}
	}
	if i.settings.Mail != nil {
		ways.Ways = append(ways.Ways, contracts.SignInWayEmail)
	}
	return ways, nil
}

// Start begins a sign-in. For an address that nobody here knows the answer is
// the same, but no email goes out: this server sends nothing to strangers, and
// tells nobody who is known.
func (i *Identity) Start(ctx context.Context, body contracts.SignInStart) (contracts.SignInStarted, error) {
	var none contracts.SignInStarted
	ways, err := i.Ways()
	if err != nil {
		return none, err
	}
	offered := false
	for _, way := range ways.Ways {
		offered = offered || way == body.Way
	}
	if !offered {
		return none, refuse(contracts.ErrorCodeWrongStep, "This server does not offer this way to sign in.")
	}
	computer := strings.TrimSpace(body.Computer)
	if computer == "" || len(computer) > 80 {
		return none, invalid("Say what this computer is called, in up to 80 letters.")
	}
	now := i.work.Now()
	secret := work.NewToken()
	begun := store.SignIn{ID: work.NewToken(), SecretHash: work.Hash(secret), Way: string(body.Way), Computer: computer, Started: now}
	started := contracts.SignInStarted{Secret: secret}
	if body.Way != contracts.SignInWayEmail {
		if body.Email != nil {
			return none, invalid("Only a link by email needs an address.")
		}
		begun.Verifier = work.NewToken()
		page, err := i.page(ctx, begun)
		if err != nil {
			return none, err
		}
		started.Page = &page
		return started, i.keep(ctx, begun, now)
	}

	if body.Email == nil {
		return none, invalid("Enter a full email address, such as name@company.com.")
	}
	email, ok := work.EmailOf(*body.Email)
	if !ok {
		return none, invalid("Enter a full email address, such as name@company.com.")
	}
	if c := i.settings.Company; c.covers(email) {
		return none, refuse(contracts.ErrorCodeWrongStep, "This address signs in with "+c.Name+".")
	}
	link := work.NewToken()
	begun.Email, begun.LinkHash = email, work.Hash(link)
	if err := i.keep(ctx, begun, now); err != nil {
		return none, err
	}
	_, known, err := work.PersonAt(i.work.Store, email)
	if err != nil {
		return none, err
	}
	if known {
		page := i.address("/sign-in/link", url.Values{"link": {begun.ID + "." + link}})
		// Not waited for, so that the time of the answer does not say who is known.
		go func() {
			if err := i.send(email, "Sign in to Asmodeus", mailText(computer, page)); err != nil {
				log.Printf("a sign-in link could not be sent: %v", err)
			}
		}()
	}
	return started, nil
}

func mailText(computer, page string) string {
	return "Open this link on " + oneLine(computer) + " to sign in to Asmodeus. It works once, for 15 minutes.\n\n" + page +
		"\n\nIf you did not ask for it, you can ignore this email. Nobody is signed in without it.\n"
}

// oneLine keeps a name that a stranger chose from adding lines or links to an email.
func oneLine(name string) string {
	return "“" + strings.Map(func(r rune) rune {
		if r < ' ' || strings.ContainsRune("/:.@“”", r) {
			return ' '
		}
		return r
	}, name) + "”"
}

func (i *Identity) address(path string, query url.Values) string {
	return strings.TrimSuffix(i.settings.Address, "/") + path + "?" + query.Encode()
}

func (i *Identity) back() string {
	return strings.TrimSuffix(i.settings.Address, "/") + "/sign-in/back"
}

func (i *Identity) keep(ctx context.Context, begun store.SignIn, now time.Time) error {
	return i.work.Store.Step(ctx, func(tx store.Tx) error {
		if err := tx.ForgetSignIns(now.Add(-rememberedFor)); err != nil {
			return err
		}
		if begun.Email != "" {
			count, err := tx.SignInsOf(begun.Email, now.Add(-linkLives))
			if err != nil {
				return err
			}
			if count >= linksAtOnce {
				return refuse(contracts.ErrorCodeWrongStep, "This address got several links just now. Use the newest one, or wait 15 minutes.")
			}
		}
		return tx.KeepSignIn(begun)
	})
}

// find reads a sign-in by its link and says what is wrong with it.
func (i *Identity) find(r store.Reader, link string) (store.SignIn, error) {
	id, secret, _ := strings.Cut(link, ".")
	begun, found, err := r.SignIn(id)
	if err != nil {
		return begun, err
	}
	if !found || len(begun.LinkHash) == 0 || subtle.ConstantTimeCompare(begun.LinkHash, work.Hash(secret)) != 1 {
		return begun, over(unknownText)
	}
	return begun, i.works(begun)
}

func (i *Identity) works(begun store.SignIn) error {
	if begun.Used {
		return over(usedText)
	}
	if !i.work.Now().Before(begun.Started.Add(linkLives)) {
		return over(oldText)
	}
	return nil
}

// Link says whether a link still works. It does not use it up, because programs
// that look through emails open links, too.
func (i *Identity) Link(link string) error {
	_, err := i.find(i.work.Store, link)
	return err
}

// Finish makes a session, once. The link proves the person. The secret proves
// that it is the app that began, so nobody can get a session by making somebody
// else open a link.
func (i *Identity) Finish(ctx context.Context, body contracts.SignInFinish) (contracts.SignedIn, error) {
	var signedIn contracts.SignedIn
	err := i.work.Store.Step(ctx, func(tx store.Tx) error {
		begun, err := i.find(tx, body.Link)
		if err != nil {
			return err
		}
		if subtle.ConstantTimeCompare(begun.SecretHash, work.Hash(body.Secret)) != 1 {
			return over(otherText)
		}
		begun.Used, begun.Verifier = true, ""
		if err := tx.KeepSignIn(begun); err != nil {
			return err
		}
		signedIn = contracts.SignedIn{Email: begun.Email}
		person, known, err := work.PersonAt(tx, begun.Email)
		if err != nil || !known {
			return err
		}
		token, err := i.work.KeepComputer(tx, person, begun.Computer)
		signedIn.Session, signedIn.Joined = &token, person.Status == contracts.PersonStatusActive
		return err
	})
	if err != nil {
		return contracts.SignedIn{}, err
	}
	return signedIn, nil
}

// Back takes the answer of GitHub or the company account, which a browser
// brings. It returns the link that leads back to the app.
func (i *Identity) Back(ctx context.Context, state, code string) (string, error) {
	begun, found, err := i.work.Store.SignIn(state)
	if err != nil {
		return "", err
	}
	if !found || begun.Verifier == "" || code == "" {
		return "", over("The sign-in did not work. Go back to Asmodeus and try again.")
	}
	if err := i.works(begun); err != nil {
		return "", err
	}
	emails, err := i.proven(ctx, begun, code)
	if err != nil {
		return "", err
	}
	email := emails[0]
	for _, one := range emails {
		_, known, err := work.PersonAt(i.work.Store, one)
		if err != nil {
			return "", err
		}
		if known {
			email = one
			break
		}
	}
	link := work.NewToken()
	return begun.ID + "." + link, i.work.Store.Step(ctx, func(tx store.Tx) error {
		// Read again: the same answer may come twice at once.
		now, found, err := tx.SignIn(state)
		if err != nil {
			return err
		}
		if !found || now.Verifier == "" {
			return over(usedText)
		}
		now.Email, now.LinkHash, now.Verifier = email, work.Hash(link), ""
		return tx.KeepSignIn(now)
	})
}

// challenge is what the page gets of a verifier.
func challenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}
