package work

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// MayExport is for an Owner only: what is in it includes everything that others
// may not see.
func (s *Service) MayExport(person contracts.Person) error {
	return (&step{Tx: onlyReads{s.Store}, Service: s, person: person}).onlyOwner()
}

var unsafeName = regexp.MustCompile(`[^\p{L}\p{N}._-]+`)

// exportName makes a part of a path out of any text.
func exportName(text string) string {
	name := strings.Trim(unsafeName.ReplaceAllString(text, "-"), "-.")
	if name == "" {
		return "without-a-name"
	}
	if letters := []rune(name); len(letters) > 80 {
		return string(letters[:80])
	}
	return name
}

// exporting writes files into the archive, each under a name of its own.
type exporting struct {
	zip  *zip.Writer
	at   time.Time
	used map[string]bool
}

func (e *exporting) add(name string, content []byte) error {
	ending := path.Ext(name)
	first := strings.TrimSuffix(name, ending)
	for n := 2; e.used[strings.ToLower(name)]; n++ {
		name = fmt.Sprintf("%s-%d%s", first, n, ending)
	}
	e.used[strings.ToLower(name)] = true
	file, err := e.zip.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: e.at})
	if err != nil {
		return err
	}
	_, err = file.Write(content)
	return err
}

// Export writes everything that is kept as a zip file: as JSON all of it, and as
// Markdown what people read.
func (s *Service) Export(ctx context.Context, to io.Writer) error {
	e := &exporting{zip: zip.NewWriter(to), at: s.Now(), used: map[string]bool{}}
	kinds := map[string][]json.RawMessage{}
	order := []string{}
	err := s.Store.Copy(ctx, func(r store.Record) error {
		kind := ""
		switch r.Table {
		case "objects":
			kind = r.Keys[0]
		case "events":
			kind = "history"
		case "oldDocuments":
			kind = "earlier-versions-of-documents"
		default:
			return nil
		}
		if _, known := kinds[kind]; !known {
			order = append(order, kind)
		}
		kinds[kind] = append(kinds[kind], json.RawMessage(r.Body))
		return nil
	})
	if err != nil {
		return err
	}
	for _, kind := range order {
		content, err := json.MarshalIndent(kinds[kind], "", "  ")
		if err != nil {
			return err
		}
		if err := e.add("json/"+exportName(kind)+".json", append(content, '\n')); err != nil {
			return err
		}
	}
	if err := s.exportWords(e); err != nil {
		return err
	}
	ids, err := s.FilesInUse()
	if err != nil {
		return err
	}
	for _, id := range ids {
		file, err := s.files.Read(id)
		if err != nil {
			return err
		}
		content, err := io.ReadAll(file)
		_ = file.Close()
		if err != nil {
			return err
		}
		if err := e.add("files/"+id, content); err != nil {
			return err
		}
	}
	return e.zip.Close()
}

// lines collects the text of a page.
type lines struct{ bytes.Buffer }

func (l *lines) add(format string, values ...any) { fmt.Fprintf(l, format+"\n", values...) }

func (l *lines) said(name, value string) {
	if value != "" {
		l.add("- %s: %s", name, value)
	}
}

func (s *Service) exportWords(e *exporting) error {
	r := s.Store
	org, _, err := organisation(r)
	if err != nil {
		return err
	}
	people, err := store.List[contracts.Person](r, store.Of{})
	if err != nil {
		return err
	}
	names := map[string]string{}
	for _, p := range people {
		names[p.Id] = p.Name
	}
	apps, err := store.List[contracts.App](r, store.Of{})
	if err != nil {
		return err
	}
	repositories, err := store.List[contracts.Repository](r, store.Of{})
	if err != nil {
		return err
	}
	keys := map[string]string{}

	var page lines
	page.add("# %s\n", org.Name)
	page.add("Exported from Asmodeus on %s. The folder `json` holds everything, the other folders what people read.\n", s.Now().In(zoneOf(org)).Format("2 January 2006"))
	page.add("## Settings\n")
	page.said("Short name", org.ShortName)
	page.said("Time zone", org.TimeZone)
	page.said("Currency", string(org.Currency))
	page.said("Run logs are kept", string(org.LogTime))
	page.add("\n## People\n")
	for _, p := range people {
		roles := []string{}
		for _, role := range p.Roles {
			roles = append(roles, string(role))
		}
		page.add("- %s, %s, %s", p.Name, strings.Join(roles, " and "), p.Status)
	}
	page.add("\n## Apps\n")
	for _, app := range apps {
		keys[app.Id] = string(app.Key)
		page.add("### %s (%s)\n", app.Name, app.Key)
		page.said("Strategy", app.Strategy)
		for _, one := range repositories {
			if one.AppId == app.Id {
				page.said("Repository", one.Name+", "+one.Place)
			}
		}
		page.add("")
	}
	if err := e.add("README.md", page.Bytes()); err != nil {
		return err
	}

	titles := map[string]string{}
	folder := func(appID, kind, number string) string {
		return exportName(keys[appID]) + "/" + kind + "/" + exportName(number)
	}
	ideas, err := store.List[contracts.Idea](r, store.Of{})
	if err != nil {
		return err
	}
	for _, idea := range ideas {
		titles[idea.Id] = idea.Number + " " + idea.Title
		var page lines
		page.add("# %s %s\n", idea.Number, idea.Title)
		page.said("State", string(idea.State))
		page.said("Owner", names[idea.OwnerId])
		at := folder(idea.AppId, "ideas", idea.Number)
		if err := s.exportItem(e, &page, at, contracts.ItemKindIdea, idea.Id, names); err != nil {
			return err
		}
	}
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return err
	}
	for _, ticket := range tickets {
		titles[ticket.Id] = ticket.Number + " " + ticket.Title
		var page lines
		page.add("# %s %s\n", ticket.Number, ticket.Title)
		page.said("State", string(ticket.State))
		page.said("Owner", names[ticket.OwnerId])
		page.said("Idea", titles[text(ticket.IdeaId)])
		at := folder(ticket.AppId, "tickets", ticket.Number)
		if err := s.exportItem(e, &page, at, contracts.ItemKindTicket, ticket.Id, names); err != nil {
			return err
		}
	}
	return s.exportDecisions(e, names, titles)
}

// exportItem writes the page of an idea or a ticket, and its documents beside it.
func (s *Service) exportItem(e *exporting, page *lines, at string, kind contracts.ItemKind, id string, names map[string]string) error {
	documents, err := store.List[contracts.Document](s.Store, of(kind, id))
	if err != nil {
		return err
	}
	messages, err := store.List[contracts.Message](s.Store, of(kind, id))
	if err != nil {
		return err
	}
	if len(documents) > 0 {
		page.add("\n## Documents\n")
	}
	for _, d := range documents {
		if d.Content == nil {
			continue
		}
		name := exportName(string(d.Type)) + ".md"
		page.add("- [%s](%s/%s), version %d, %s", d.Type, path.Base(at), name, d.Version, d.State)
		if err := e.add(at+"/"+name, []byte(*d.Content)); err != nil {
			return err
		}
	}
	if len(messages) > 0 {
		page.add("\n## Conversation\n")
	}
	for _, m := range messages {
		by := "Asmodeus"
		if m.PersonId != nil {
			by = names[*m.PersonId]
		}
		page.add("**%s**, %s\n\n%s\n", by, m.CreatedAt.Format("2 January 2006 15:04"), m.Text)
	}
	return e.add(at+".md", page.Bytes())
}

func (s *Service) exportDecisions(e *exporting, names, titles map[string]string) error {
	cards, err := store.List[contracts.Decision](s.Store, store.Of{})
	if err != nil {
		return err
	}
	slices.SortStableFunc(cards, func(a, b contracts.Decision) int { return a.CreatedAt.Compare(b.CreatedAt) })
	var page lines
	page.add("# Decisions\n")
	for _, card := range cards {
		page.add("## %s\n", card.Question)
		page.said("About", titles[card.ItemId])
		page.said("State", string(card.State))
		page.said("Asked on", card.CreatedAt.Format("2 January 2006"))
		for _, one := range card.Signatures {
			page.said("Signed by", names[one.PersonId]+", "+one.At.Format("2 January 2006"))
		}
		page.said("Answer", text(card.Answer))
		page.said("Note", lastNote(card))
		page.add("")
	}
	return e.add("decisions.md", page.Bytes())
}
