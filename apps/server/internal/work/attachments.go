package work

import (
	"context"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// wrongLink says what a link looks like.
const wrongLink = "This is not a web address or a ticket ID, such as figma.com/file/… or PAY-131."

// KeepFiles opens the folder for attached files and clears what a stop left
// behind there.
func (s *Service) KeepFiles(path string) (err error) {
	if s.files, err = files.Open(path); err != nil {
		return err
	}
	all, err := store.List[contracts.Attachment](s.Store, store.Of{})
	if err != nil {
		return err
	}
	needed := map[string]bool{}
	for _, one := range all {
		needed[text(one.Content)] = !one.Removed
	}
	if err := s.picturesInUse(needed); err != nil {
		return err
	}
	return s.files.Sweep(func(id string) bool { return needed[id] })
}

// mayAttach refuses items that do not exist, and those that the person of this
// step may not change.
func (s *step) mayAttach(kind contracts.AttachedTo, id string) error {
	who, err := s.asker()
	if err != nil {
		return err
	}
	return who.Attached(kind, id, contracts.LevelEdit)
}

// Attachments lists what is attached to an item.
func (s *Service) Attachments(kind contracts.AttachedTo, id string) ([]contracts.Attachment, error) {
	return attachmentsOf(s.Store, kind, id)
}

func attachmentsOf(r store.Reader, kind contracts.AttachedTo, id string) ([]contracts.Attachment, error) {
	all, err := store.List[contracts.Attachment](r, store.Of{Kind: string(kind), ID: id})
	here := make([]contracts.Attachment, 0, len(all))
	for _, one := range all {
		if !one.Removed {
			one.Content = nil
			here = append(here, one)
		}
	}
	return here, err
}

// AttachFile keeps a file and attaches it. The content is on the disk first: a
// stop in between leaves a file that the next start clears away.
func (s *Service) AttachFile(ctx context.Context, person contracts.Person, to contracts.Attachment, content io.Reader) (contracts.Attachment, error) {
	to.Name = fileName(to.Name)
	if to.Name == "" {
		return to, invalid("The file has no name.")
	}
	kept, err := s.files.Keep(content)
	if errors.Is(err, files.ErrTooLarge) {
		return to, invalid(TooLarge)
	}
	if err != nil {
		return to, err
	}
	to.Kind, to.PersonId = contracts.AttachmentKindFile, person.Id
	to.Size, to.Fingerprint, to.Content = &kept.Size, &kept.Fingerprint, &kept.ID
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
		// Asked again: reading a large file takes time.
		if err := st.mayAttach(to.ItemKind, to.ItemId); err != nil {
			return err
		}
		return st.attach(&to)
	})
	// Not kept: something refused it, or it is there already.
	if err != nil || *to.Content != kept.ID {
		err = errors.Join(err, s.files.Remove(kept.ID))
	}
	to.Content = nil
	if err != nil {
		return to, err
	}
	return to, nil
}

// attach saves it. The same file or link on the same item is the same
// attachment, so that asking again after a lost answer attaches nothing twice.
// The newest word on whether the agent may read it holds.
func (s *step) attach(one *contracts.Attachment) error {
	all, err := store.List[contracts.Attachment](s, store.Of{Kind: string(one.ItemKind), ID: one.ItemId})
	if err != nil {
		return err
	}
	for _, other := range all {
		if !other.Removed && other.Kind == one.Kind && other.Name == one.Name &&
			text(other.Fingerprint) == text(one.Fingerprint) && text(other.Address) == text(one.Address) {
			if other.ForAgent == one.ForAgent {
				*one = other
				return nil
			}
			other.ForAgent = one.ForAgent
			*one = other
			break
		}
	}
	return s.save(one)
}

// TooLarge is the answer to a file above the limit.
const TooLarge = "This file is larger than 25 MB. Attach a smaller one, or a link to it."

// fileName keeps the last part of a name, without what could fool a reader.
func fileName(name string) string {
	name = name[strings.LastIndexAny(name, `/\`)+1:]
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return -1
		}
		return r
	}, name))
	if name == "." || name == ".." {
		return ""
	}
	if runes := []rune(name); len(runes) > 200 {
		end := []rune(filepath.Ext(name))
		if len(end) > 20 {
			end = nil
		}
		name = string(runes[:200-len(end)]) + string(end)
	}
	return name
}

// AttachLink attaches a web address, or an item by its number.
func (s *Service) AttachLink(ctx context.Context, person contracts.Person, body contracts.NewLink) (one contracts.Attachment, err error) {
	one = contracts.Attachment{ItemKind: body.ItemKind, ItemId: body.ItemId, PersonId: person.Id, ForAgent: body.ForAgent}
	link := strings.TrimSpace(body.Link)
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
		if err := st.mayAttach(body.ItemKind, body.ItemId); err != nil {
			return err
		}
		if itemNumber.MatchString(link) {
			if err := st.target(&one, strings.ToUpper(link)); err != nil {
				return err
			}
		} else {
			address, ok := webAddress(link)
			if !ok {
				return invalid(wrongLink)
			}
			one.Kind, one.Name, one.Address = contracts.AttachmentKindLink, link, &address
		}
		return st.attach(&one)
	})
	return one, err
}

var (
	itemNumber = regexp.MustCompile(`(?i)^[a-z][a-z0-9]*-r?[0-9]+$`)
	host       = regexp.MustCompile(`(?i)^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+(xn--[a-z0-9-]+|[a-z]{2,})$`)
)

// webAddress completes and checks an address. Nothing is ever fetched from it.
func webAddress(link string) (string, bool) {
	if len(link) > 2000 || strings.ContainsFunc(link, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) {
		return "", false
	}
	if !strings.Contains(link, "://") {
		link = "https://" + link
	}
	address, err := url.Parse(link)
	// A name with a password in the address would be shown to everybody.
	if err != nil || address.Scheme != "https" && address.Scheme != "http" || address.User != nil || !host.MatchString(address.Hostname()) {
		return "", false
	}
	return address.String(), true
}

// target finds the item with a number. One that the person may not see is
// answered like one that does not exist.
func (s *step) target(one *contracts.Attachment, number string) error {
	who, err := s.asker()
	if err != nil {
		return err
	}
	found := func(kind contracts.ObjectKind, id string) {
		one.Kind, one.Name = contracts.AttachmentKindItem, number
		one.Target = &struct {
			Id   string               `json:"id"`
			Kind contracts.ObjectKind `json:"kind"`
		}{id, kind}
	}
	ideas, err := store.List[contracts.Idea](s, store.Of{})
	if err != nil {
		return err
	}
	for _, idea := range ideas {
		if idea.Number == number {
			found(contracts.ObjectKindIdea, idea.Id)
		}
	}
	tickets, err := store.List[contracts.Ticket](s, store.Of{})
	if err != nil {
		return err
	}
	for _, ticket := range tickets {
		if ticket.Number == number {
			found(contracts.ObjectKindTicket, ticket.Id)
		}
	}
	releases, err := store.List[contracts.Release](s, store.Of{})
	if err != nil {
		return err
	}
	for _, release := range releases {
		if release.Number == number {
			found(contracts.ObjectKindRelease, release.Id)
		}
	}
	if one.Target != nil {
		if err = who.See(one.Target.Kind, one.Target.Id); err == nil || !access.Refused(err) {
			return err
		}
	}
	return invalid("There is no " + number + " that you can open.")
}

// attachment reads one that is still there.
func attachment(r store.Reader, id string) (contracts.Attachment, error) {
	one, err := store.Get[contracts.Attachment](r, id)
	if err == nil && one.Removed {
		err = store.ErrNotFound
	}
	return one, err
}

// ChangeAttachment says whether the agent may read it, or moves what a person
// kept to an item.
func (s *Service) ChangeAttachment(ctx context.Context, person contracts.Person, id string, body contracts.AttachmentChange) (one contracts.Attachment, err error) {
	if (body.ItemKind == nil) != (body.ItemId == nil) {
		return one, invalid("Name the item with its kind and its id.")
	}
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if one, err = attachment(st, id); err != nil {
			return err
		}
		if err := st.mayAttach(one.ItemKind, one.ItemId); err != nil {
			return err
		}
		if body.ForAgent != nil {
			one.ForAgent = *body.ForAgent
		}
		// Asked twice, it is there already.
		if body.ItemKind != nil && (*body.ItemKind != one.ItemKind || *body.ItemId != one.ItemId) {
			// From one item to another would show it to other people.
			if one.ItemKind != contracts.AttachedToPerson {
				return refuse(contracts.ErrorCodeWrongStep, "This is attached already. Attach it again where you need it.")
			}
			if err := st.mayAttach(*body.ItemKind, *body.ItemId); err != nil {
				return err
			}
			one.ItemKind, one.ItemId = *body.ItemKind, *body.ItemId
		}
		return st.save(&one)
	})
	one.Content = nil
	return one, err
}

// RemoveAttachment removes it with its content.
func (s *Service) RemoveAttachment(ctx context.Context, person contracts.Person, id string) error {
	var one contracts.Attachment
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) (err error) {
		if one, err = attachment(st, id); err != nil {
			return err
		}
		if err := st.mayAttach(one.ItemKind, one.ItemId); err != nil {
			return err
		}
		one.Removed = true
		return st.save(&one)
	})
	if err != nil || one.Content == nil {
		return err
	}
	// If this fails, the next start does it.
	return s.files.Remove(*one.Content)
}

// OpenFile opens the content of an attached file.
func (s *Service) OpenFile(id string) (contracts.Attachment, *os.File, error) {
	one, err := attachment(s.Store, id)
	if err == nil && one.Content == nil {
		err = store.ErrNotFound
	}
	if err != nil {
		return one, nil, err
	}
	content, err := s.files.Read(*one.Content)
	return one, content, err
}

// JobFile opens a file for the runner that has a job, if its person allowed it
// for the agent of this item.
func (s *Service) JobFile(ctx context.Context, person contracts.Person, jobID, token, id string) (one contracts.Attachment, content *os.File, err error) {
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		job, err := st.running(jobID, 0, token)
		if err != nil {
			return err
		}
		run, err := store.Get[contracts.StageRun](st, job.StageRunId)
		if err != nil {
			return err
		}
		it, err := load(st, run.ItemKind, run.ItemId)
		if err != nil {
			return err
		}
		allowed, err := st.forAgent(it)
		if err == nil && !slices.ContainsFunc(allowed, func(a contracts.Attachment) bool { return a.Id == id }) {
			err = store.ErrNotFound
		}
		return err
	})
	if err != nil {
		return one, nil, err
	}
	return s.OpenFile(id)
}

// forAgent lists what the agent of an item may read: that of the item, and of
// the idea it came from. Of the others the runner does not even hear.
func (s *step) forAgent(it item) ([]contracts.Attachment, error) {
	places := []struct {
		kind contracts.AttachedTo
		id   string
	}{{contracts.AttachedTo(it.kind), it.id()}}
	if it.ticket != nil && it.ticket.IdeaId != nil {
		places = append(places, places[0])
		places[1].kind, places[1].id = contracts.AttachedToIdea, *it.ticket.IdeaId
	}
	allowed := []contracts.Attachment{}
	for _, place := range places {
		all, err := attachmentsOf(s, place.kind, place.id)
		if err != nil {
			return nil, err
		}
		for _, one := range all {
			if one.ForAgent {
				allowed = append(allowed, one)
			}
		}
	}
	return allowed, nil
}
