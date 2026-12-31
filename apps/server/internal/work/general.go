package work

import (
	"context"
	"errors"
	"net/url"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/rates"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// weekdays is the week of the calendar, from Sunday.
var weekdays = []contracts.WorkDay{contracts.WorkDaySunday, contracts.WorkDayMonday, contracts.WorkDayTuesday, contracts.WorkDayWednesday,
	contracts.WorkDayThursday, contracts.WorkDayFriday, contracts.WorkDaySaturday}

// usualWeek is the one of a new organisation.
var usualWeek = weekdays[1:6]

// workDays are those of an organisation. Where nobody chose any, every day counts.
func workDays(o contracts.Organisation) []contracts.WorkDay {
	if days := orNone(o.WorkDays); len(days) > 0 {
		return days
	}
	// The week begins on Monday.
	return append(slices.Clone(weekdays[1:]), weekdays[0])
}

// IsWorkDay says whether people work on the day of a time.
func (s *Service) IsWorkDay(at time.Time) (bool, error) {
	org, _, err := organisation(s.Store)
	return slices.Contains(workDays(org), weekdays[at.In(zoneOf(org)).Weekday()]), err
}

// onWorkDay moves a time to the next working day, at the same hour.
func onWorkDay(o contracts.Organisation, at time.Time) time.Time {
	in := at.In(zoneOf(o))
	for range 7 {
		if slices.Contains(workDays(o), weekdays[in.Weekday()]) {
			return in.In(at.Location())
		}
		in = in.AddDate(0, 0, 1)
	}
	return at
}

// ShowMoneyWith lets amounts be shown in another currency.
func (s *Service) ShowMoneyWith(r *rates.Rates) { s.rates = r }

// ShownMoney is how amounts are shown, or nothing for dollars.
func (s *Service) ShownMoney(o contracts.Organisation) *contracts.ShownMoney {
	return s.rates.Of(o.Currency)
}

// Organisation is the one of this server, if there is one yet.
func (s *Service) Organisation() (contracts.Organisation, bool, error) { return organisation(s.Store) }

// General are the settings of the whole organisation. How people sign in is
// known elsewhere.
func (s *Service) General() (contracts.General, error) {
	var g contracts.General
	o, found, err := organisation(s.Store)
	if err == nil && !found {
		err = store.ErrNotFound
	}
	if err != nil {
		return g, err
	}
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return g, err
	}
	g = contracts.General{
		Revision: o.Revision, Name: o.Name, ShortName: o.ShortName, OwnerIds: []string{}, Offer: o.Offer, TimeZone: zoneOf(o).String(),
		WorkDays: workDays(o), Currency: o.Currency, Money: s.ShownMoney(o), LogTime: o.LogTime, DocsRepository: o.DocsRepository,
		Storage: contracts.GeneralStorage(o.Storage), Repositories: []contracts.HostedRepository{}, Ways: contracts.SignInWays{Ways: []contracts.SignInWay{}},
	}
	if g.Currency == "" {
		g.Currency = contracts.CurrencyUSD
	}
	if g.LogTime == "" {
		g.LogTime = defaultLogTime
	}
	if g.Storage == "" {
		g.Storage = contracts.GeneralStorage(contracts.OrganisationStorageLocal)
	}
	for _, p := range people {
		if isOwner(p) && p.Status == contracts.PersonStatusActive {
			g.OwnerIds = append(g.OwnerIds, p.Id)
		}
	}
	if g.SignedInDays, err = SignedInDays(s.Store); err != nil {
		return g, err
	}
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return g, err
	}
	names := map[string]string{}
	for _, app := range apps {
		if !app.Archived {
			names[app.Id] = app.Name
		}
	}
	repositories, err := store.List[contracts.Repository](s.Store, store.Of{})
	for _, r := range repositories {
		if app, inUse := names[r.AppId]; inUse {
			g.Repositories = append(g.Repositories, contracts.HostedRepository{Id: r.Id, Name: r.Name, App: app, Host: optionalText(hostOf(r.Place))})
		}
	}
	return g, err
}

var hosts = map[string]string{"github.com": "GitHub", "gitlab.com": "GitLab", "bitbucket.org": "Bitbucket"}

// hostOf names the Git host of an address, and is empty for a folder.
func hostOf(place string) string {
	host := ""
	if u, err := url.Parse(place); err == nil && u.Host != "" {
		host = u.Hostname()
	} else if at, _, found := strings.Cut(place, ":"); found && !filepath.IsAbs(place) {
		_, host, _ = strings.Cut(at, "@")
		if host == "" {
			host = at
		}
	}
	host = strings.ToLower(host)
	if name, known := hosts[host]; known {
		return name
	}
	return host
}

var (
	oneWord     = regexp.MustCompile(`^\S+$`)
	docsAddress = regexp.MustCompile(`^(https://[^\s@?#]+|ssh://[^\s?#]+|[\w.-]+@[\w.-]+:[^\s?#]+)$`)
	branchName  = regexp.MustCompile(`^[A-Za-z0-9][\w./-]*$`)
)

func checkDocs(d contracts.DocsRepository) error {
	if u, err := url.Parse(d.Address); err == nil && u.User != nil {
		if _, secret := u.User.Password(); secret {
			return invalid("Leave the password out of the address. Git uses the sign-in that this computer has.")
		}
	}
	if !docsAddress.MatchString(d.Address) {
		return invalid("Enter the address of a repository, such as https://github.com/acme/docs.")
	}
	if !branchName.MatchString(d.MainBranch) || strings.Contains(d.MainBranch, "..") {
		return invalid("This is no name of a branch.")
	}
	return nil
}

// ChangeOrganisation changes what is named and leaves the rest.
func (s *Service) ChangeOrganisation(ctx context.Context, person contracts.Person, body contracts.OrganisationChange) error {
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		o, found, err := organisation(st)
		if err == nil && !found {
			err = store.ErrNotFound
		}
		if err != nil {
			return err
		}
		who, err := st.asker()
		if err != nil {
			return err
		}
		if err := who.Need(contracts.FeatureSettings, contracts.LevelEdit, false); err != nil {
			return err
		}
		if o.Revision != body.Revision {
			return &Conflict{Message: "Somebody else changed these settings first.", Sent: body, Saved: o}
		}
		if body.Name != nil {
			if o.Name = strings.Join(strings.Fields(*body.Name), " "); o.Name == "" || len([]rune(o.Name)) > 80 {
				return invalid("A name is needed, with 80 signs at most.")
			}
		}
		if body.ShortName != nil {
			if o.ShortName = strings.TrimSpace(*body.ShortName); !oneWord.MatchString(o.ShortName) || len([]rune(o.ShortName)) > 4 {
				return invalid("The short name has one to four signs.")
			}
		}
		if body.TimeZone != nil {
			// Local is that of the server, not of the organisation.
			if _, err := time.LoadLocation(*body.TimeZone); err != nil || *body.TimeZone == "" || *body.TimeZone == "Local" {
				return invalid("Choose a time zone from the list.")
			}
			o.TimeZone = *body.TimeZone
		}
		if body.WorkDays != nil {
			days := slices.DeleteFunc(slices.Clone(weekdays), func(d contracts.WorkDay) bool { return !slices.Contains(*body.WorkDays, d) })
			if len(days) == 0 {
				return invalid("Choose at least one working day.")
			}
			// The week begins on Monday.
			if days[0] == contracts.WorkDaySunday {
				days = append(days[1:], days[0])
			}
			o.WorkDays = &days
		}
		if body.Currency != nil {
			o.Currency = *body.Currency
		}
		if body.SignedInDays != nil {
			if !body.SignedInDays.Valid() {
				return invalid("Choose 7, 30 or 90 days.")
			}
			o.SignedInDays = new(int(*body.SignedInDays))
		}
		if body.LogTime != nil {
			o.LogTime = *body.LogTime
		}
		if isTrue(body.DocsInApps) {
			o.DocsRepository = nil
		} else if body.DocsRepository != nil {
			docs := contracts.DocsRepository{Address: strings.TrimSpace(body.DocsRepository.Address), MainBranch: strings.TrimSpace(body.DocsRepository.MainBranch)}
			if err := checkDocs(docs); err != nil {
				return err
			}
			o.DocsRepository = &docs
		}
		return st.save(&o)
	})
	if err == nil && body.Currency != nil && *body.Currency != contracts.CurrencyUSD && s.rates != nil {
		// The page shows the rate at once. Without a network it comes later.
		_ = s.rates.Look(ctx)
	}
	return err
}

// OfferOwnership asks somebody to become the Owner in the place of the person.
func (s *Service) OfferOwnership(ctx context.Context, person contracts.Person, id string) error {
	return s.offer(ctx, person, func(st *step, o *contracts.Organisation) error {
		if o.Offer != nil {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody is asked already. Take that back first.")
		}
		p, err := store.Get[contracts.Person](st, id)
		if err != nil {
			return err
		}
		if p.Id == st.person.Id || p.Status != contracts.PersonStatusActive || isOwner(p) {
			return invalid("Choose an active person who is not an Owner yet.")
		}
		o.Offer = &contracts.Offer{PersonId: p.Id, ById: st.person.Id, At: st.Now().UTC()}
		return nil
	})
}

// TakeBackOwnership ends the question before it is answered.
func (s *Service) TakeBackOwnership(ctx context.Context, person contracts.Person) error {
	return s.offer(ctx, person, func(_ *step, o *contracts.Organisation) error {
		if o.Offer == nil {
			return refuse(contracts.ErrorCodeWrongStep, "Nobody is asked to become the Owner.")
		}
		o.Offer = nil
		return nil
	})
}

func (s *Service) offer(ctx context.Context, person contracts.Person, change func(*step, *contracts.Organisation) error) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		o, found, err := organisation(st)
		if err == nil && !found {
			err = store.ErrNotFound
		}
		if err != nil {
			return err
		}
		if err := st.onlyOwner(); err != nil {
			return err
		}
		if err := change(st, &o); err != nil {
			return err
		}
		return st.save(&o)
	})
}

// onlyOwner reads the person again: their role may have changed meanwhile.
func (s *step) onlyOwner() error {
	now, err := store.Get[contracts.Person](s, s.person.Id)
	if err != nil {
		return err
	}
	if !isOwner(now) || now.Status != contracts.PersonStatusActive {
		return refuse(contracts.ErrorCodeNotAllowed, "Only an Owner can do this.")
	}
	return nil
}

// AnswerOwnership makes the person the Owner, and an Admin out of who asked. When
// they decline, nothing changes.
func (s *Service) AnswerOwnership(ctx context.Context, person contracts.Person, accepts bool) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		o, _, err := organisation(st)
		if err != nil {
			return err
		}
		if o.Offer == nil || o.Offer.PersonId != person.Id {
			return refuse(contracts.ErrorCodeWrongStep, "Nobody asks you any more to become the Owner.")
		}
		before, err := store.Get[contracts.Person](st, o.Offer.ById)
		if err != nil {
			return err
		}
		o.Offer = nil
		if !accepts {
			return st.save(&o)
		}
		if !isOwner(before) || before.Status != contracts.PersonStatusActive {
			return refuse(contracts.ErrorCodeWrongStep, before.Name+" is not the Owner any more.")
		}
		now, err := store.Get[contracts.Person](st, person.Id)
		if err != nil {
			return err
		}
		now.Roles, before.Roles = []contracts.Role{contracts.RoleOwner}, []contracts.Role{contracts.RoleAdmin}
		if err := st.save(&now); err != nil {
			return err
		}
		if err := st.save(&before); err != nil {
			return err
		}
		o.OwnerIds = slices.DeleteFunc(append(orEmpty(o.OwnerIds), now.Id), func(id string) bool { return id == before.Id })
		return st.save(&o)
	})
}

func orEmpty(ids []string) []string { return append([]string{}, ids...) }

// offered tells the person who is asked to become the Owner.
func (s *Service) offered(person contracts.Person, people []contracts.Person, inbox *contracts.Inbox) error {
	o, _, err := organisation(s.Store)
	if err != nil || o.Offer == nil || o.Offer.PersonId != person.Id {
		return err
	}
	news := contracts.InboxNews{Kind: contracts.InboxNewsKindOwnerOffered, At: o.Offer.At,
		Item: contracts.InboxItem{Kind: contracts.ObjectKindOrganisation, Id: o.Id, Title: o.Name, OwnerId: &person.Id}}
	for _, p := range people {
		if p.Id == o.Offer.ById {
			news.By = &p.Name
		}
	}
	inbox.News = append(inbox.News, news)
	return nil
}

// FilesInUse lists the attached files that belong to something.
func (s *Service) FilesInUse() ([]string, error) {
	needed := map[string]bool{}
	all, err := store.List[contracts.Attachment](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, one := range all {
		if id := text(one.Content); id != "" && !one.Removed {
			needed[id] = true
		}
	}
	if err := s.picturesInUse(needed); err != nil {
		return nil, err
	}
	ids := []string{}
	for id := range needed {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	return ids, nil
}

// Files is the folder of the attached files.
func (s *Service) Files() *files.Folder { return s.files }

// AtWork is how many jobs computers have in hand now, also merges.
func (s *Service) AtWork() (count int, err error) {
	jobs, err := store.List[contracts.Job](s.Store, store.Of{})
	for _, job := range jobs {
		if job.End == nil && job.Computer != nil && job.BrokeOff == nil && job.LeaseUntil != nil && job.LeaseUntil.After(s.Now()) {
			count++
		}
	}
	return count, err
}

// AllPaused says whether somebody paused all agents.
func (s *Service) AllPaused() (bool, error) {
	o, _, err := organisation(s.Store)
	return o.AgentsPaused != nil, err
}

// LivesOn writes down where the data lives after it moved, who moved it, and
// lets the agents go on when the move had paused them. On one computer only the
// person who moved it is left; the others keep their names on what they did.
func (s *Service) LivesOn(ctx context.Context, ownerID string, storage contracts.OrganisationStorage, goOn bool) error {
	person, err := store.Get[contracts.Person](s.Store, ownerID)
	if err != nil {
		return err
	}
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		o, found, err := organisation(st)
		if err != nil || !found {
			return err
		}
		if o.Storage != storage || goOn && o.AgentsPaused != nil {
			o.Storage = storage
			if goOn {
				o.AgentsPaused = nil
			}
			if storage == contracts.OrganisationStorageLocal {
				o.Offer = nil
			}
			if err := st.save(&o); err != nil {
				return err
			}
		}
		if storage != contracts.OrganisationStorageLocal {
			return nil
		}
		people, err := store.List[contracts.Person](st, store.Of{})
		if err != nil {
			return err
		}
		for _, p := range people {
			if p.Id == ownerID || p.Status == contracts.PersonStatusDeactivated {
				continue
			}
			p.Status, p.StandIn = contracts.PersonStatusDeactivated, nil
			if err := st.save(&p); err != nil {
				return err
			}
		}
		return nil
	})
}

// NameEmail writes down the address with which a person signs in on a team
// server. Alone on a computer nobody needed one.
func (s *Service) NameEmail(ctx context.Context, person contracts.Person, address string) error {
	email, ok := EmailOf(address)
	if !ok {
		return invalid("Enter a full email address, such as name@company.com.")
	}
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		now, err := store.Get[contracts.Person](st, person.Id)
		if err != nil || strings.EqualFold(now.Email, email) {
			return err
		}
		if other, found, err := PersonAt(st, email); err != nil {
			return err
		} else if found && other.Id != now.Id {
			return invalid("This address belongs to " + other.Name + ".")
		}
		now.Email = email
		return st.save(&now)
	})
}

// LetIn makes a session for an Owner who came with a code of the server itself.
// Activity shows it.
func (s *Service) LetIn(ctx context.Context, ownerID, computer string, made time.Time) (contracts.Person, string, error) {
	person, err := store.Get[contracts.Person](s.Store, ownerID)
	if err != nil {
		return person, "", err
	}
	if !isOwner(person) || person.Status != contracts.PersonStatusActive {
		return person, "", refuse(contracts.ErrorCodeNotAllowed, "The code is for somebody who is not an Owner any more.")
	}
	var token string
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		o, found, err := organisation(st)
		if err == nil && !found {
			err = store.ErrNotFound
		}
		if err != nil {
			return err
		}
		st.letIn = &contracts.SettingChange{Setting: contracts.SettingKeySignInCode, After: map[string]any{"computer": computer, "madeAt": made.UTC().Format(time.RFC3339)}}
		if err := st.save(&o); err != nil {
			return err
		}
		token, err = s.KeepComputer(st, person, computer)
		return err
	})
	return person, token, err
}

// Delete removes everything that is kept. The caller stops the agents before.
func (s *Service) Delete(ctx context.Context, person contracts.Person, name string) error {
	now, err := store.Get[contracts.Person](s.Store, person.Id)
	if err != nil {
		return err
	}
	if !isOwner(now) || now.Status != contracts.PersonStatusActive {
		return refuse(contracts.ErrorCodeNotAllowed, "Only an Owner can delete the organisation.")
	}
	o, found, err := organisation(s.Store)
	if err == nil && !found {
		err = store.ErrNotFound
	}
	if err != nil {
		return err
	}
	if name != o.Name {
		return invalid("Type the name of the organisation to delete it.")
	}
	at, err := s.AtWork()
	if err != nil {
		return err
	}
	if at > 0 {
		return refuse(contracts.ErrorCodeWrongStep, "Agents are working. Pause all of them in Running first.")
	}
	files, err := s.FilesInUse()
	if err != nil {
		return err
	}
	if err := s.Store.Clear(ctx); err != nil {
		return err
	}
	for _, id := range files {
		err = errors.Join(err, s.files.Remove(id))
	}
	return err
}

// Stopped is why nothing can be changed now, or nil.
func (s *Service) Stopped() error {
	if held, ok := s.Store.(interface{ Stopped() error }); ok {
		return held.Stopped()
	}
	return nil
}
