package work

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	sharedFolder     = "shared"
	agreementsFolder = "agreements"
	ideasFolder      = "ideas"
	ideaFolder       = "idea:"
	// The pages that the app makes itself. Each app has one of each.
	mapPage     = "map"
	screensPage = "screens"

	mostFolderName = 80
	mostFolders    = 5
	foundSigns     = 90
)

// alwaysThere are the folders that every app has.
var alwaysThere = []contracts.KnowledgeFolderLine{
	{Id: "product", Name: "Product", About: new("What the app is for, its words and its rules"), Holds: true},
	{Id: "design", Name: "Design", About: new("The screens and how they look"), Holds: true},
	{Id: "architecture", Name: "Architecture", About: new("Parts of the app, how they talk to each other, and decisions"), Holds: true},
	{Id: agreementsFolder, Name: "Agreements", Parent: new("architecture"), About: new("How the parts of the software talk to each other, read from the code")},
	{Id: "engineering", Name: "Engineering", About: new("Conventions, setup, testing and what to do when something fails"), Holds: true},
	{Id: ideasFolder, Name: "Ideas", About: new("One folder for each idea, with what was written for it")},
}

// knowledge is what the pages of an app are read from.
type knowledge struct {
	app        contracts.App
	names      map[string]string
	agreements []contracts.Agreement
	pages      []contracts.Page
	ideas      []contracts.Idea
	documents  map[string]contracts.Document
}

// aPage is a page with its text.
type aPage struct {
	contracts.PageLine
	text string
}

func (s *step) knowledge(who access.Asker, appID string) (k knowledge, err error) {
	if k.app, err = store.Get[contracts.App](s, appID); err != nil {
		return k, err
	}
	repositories, agreements, err := s.readBy(appID)
	if err != nil {
		return k, err
	}
	k.agreements, k.names, k.documents = agreements, map[string]string{}, map[string]contracts.Document{}
	for _, r := range repositories {
		k.names[r.Id] = r.Name
	}
	if k.pages, err = s.pagesOf(appID); err != nil {
		return k, err
	}
	k.pages = slices.DeleteFunc(k.pages, func(p contracts.Page) bool {
		return p.State == contracts.PageStateDraft && p.OwnerId != who.Person.Id
	})
	ideas, err := store.List[contracts.Idea](s, store.Of{})
	if err != nil {
		return k, err
	}
	ideas = slices.DeleteFunc(ideas, func(i contracts.Idea) bool { return i.AppId != appID })
	k.ideas, err = access.Visible(ideas, who.SeeIdea)
	return k, err
}

// pagesOf are the written pages that an app reads: its own and those of all apps.
func (s *step) pagesOf(appID string) ([]contracts.Page, error) {
	all, err := store.List[contracts.Page](s, store.Of{})
	return slices.DeleteFunc(all, func(p contracts.Page) bool {
		return isTrue(p.Removed) || p.State == contracts.PageStateArchived || p.AppId != nil && *p.AppId != appID
	}), err
}

// stateNow is out of date as soon as the day of the next look has passed.
func (s *step) stateNow(p contracts.Page) contracts.PageState {
	if p.State == contracts.PageStateCurrent && p.ReviewDate != nil && *p.ReviewDate < s.Now().UTC().Format(time.DateOnly) {
		return contracts.PageStateOutOfDate
	}
	return p.State
}

var documentNames = map[contracts.DocumentType]string{
	contracts.DocumentTypeBrief: "Brief", contracts.DocumentTypeRequirements: "Requirements", contracts.DocumentTypeScreenMap: "Screen map",
	contracts.DocumentTypeSplit: "Tickets",
}

// all are the pages in the order of the tree.
func (s *step) all(k knowledge) ([]aPage, []contracts.KnowledgeFolderLine, error) {
	pages, folders := []aPage{}, []contracts.KnowledgeFolderLine{}
	for _, p := range k.pages {
		last := p.Versions[len(p.Versions)-1]
		pages = append(pages, aPage{contracts.PageLine{
			Id: p.Id, Kind: contracts.PageKindWritten, Title: p.Title, Folder: p.Folder, State: s.stateNow(p), OwnerId: &p.OwnerId,
			ChangedAt: &last.At, ChangedById: last.ById,
		}, p.Text})
	}
	if m := k.app.Map; m != nil {
		pages = append(pages, aPage{contracts.PageLine{
			Id: mapPage, Kind: contracts.PageKindMap, Title: mapTitle, Folder: "architecture", State: contracts.PageStateCurrent,
			OwnerId: &m.PersonId, ChangedAt: &m.At, ChangedById: &m.PersonId,
		}, mapText(*m)})
	}
	if menu := orNone(k.app.Menu); len(menu) > 0 {
		pages = append(pages, aPage{contracts.PageLine{
			Id: screensPage, Kind: contracts.PageKindScreens, Title: "The screens of the app", Folder: "design", State: contracts.PageStateCurrent,
		}, menuText(menu)})
	}
	for _, a := range k.agreements {
		pages = append(pages, aPage{contracts.PageLine{
			Id: a.Id, Kind: contracts.PageKindAgreement, Folder: agreementsFolder, State: contracts.PageStateFixed, ChangedAt: &a.UpdatedAt,
			Title: k.names[a.FromRepositoryId] + " and " + k.names[a.ToRepositoryId] + ", version " + strconv.Itoa(a.Version),
		}, agreementText(k, a)})
	}
	for _, idea := range k.ideas {
		documents, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, idea.Id))
		if err != nil {
			return nil, nil, err
		}
		folder := ideaFolder + idea.Id
		for _, d := range documents {
			name, shown := documentNames[d.Type]
			if !shown || text(d.Content) == "" {
				continue
			}
			state := map[contracts.DocumentState]contracts.PageState{
				contracts.DocumentStateWriting: contracts.PageStateDraft, contracts.DocumentStateInReview: contracts.PageStateInReview,
				contracts.DocumentStateSigned: contracts.PageStateCurrent,
			}[d.State]
			pages = append(pages, aPage{contracts.PageLine{
				Id: d.Id, Kind: contracts.PageKindDocument, Title: name, Folder: folder, State: state, OwnerId: &idea.OwnerId,
				ChangedAt: &d.UpdatedAt, ChangedById: d.AuthorId, IdeaId: &idea.Id,
			}, *d.Content})
			k.documents[d.Id] = d
			if len(folders) == 0 || folders[len(folders)-1].Id != folder {
				folders = append(folders, contracts.KnowledgeFolderLine{Id: folder, Name: idea.Title + " · " + string(idea.Number), Parent: new(ideasFolder)})
			}
		}
	}
	slices.SortStableFunc(pages, func(a, b aPage) int {
		if a.Kind == contracts.PageKindDocument && b.Kind == contracts.PageKindDocument {
			// The documents of an idea stand in the order they are written in.
			return 0
		}
		return cmp.Compare(strings.ToLower(a.Title), strings.ToLower(b.Title))
	})
	return pages, folders, nil
}

func mapText(m contracts.AppMap) string {
	var b strings.Builder
	list := func(title string, all []contracts.MapPart) {
		if len(all) == 0 {
			return
		}
		b.WriteString("## " + title + "\n\n")
		for _, p := range all {
			b.WriteString("- **" + p.Name + "**: " + p.About)
			if p.Place != nil {
				b.WriteString(" (`" + *p.Place + "`)")
			}
			b.WriteString("\n")
		}
		b.WriteString("\n")
	}
	list("What it is about", m.Areas)
	list("Its parts", m.Parts)
	if len(m.Answers) > 0 {
		b.WriteString("## What people said\n\n")
		for _, a := range m.Answers {
			b.WriteString("- " + a.Question + " **" + a.Answer + "**\n")
		}
	}
	return strings.TrimSpace(b.String())
}

func menuText(menu []contracts.MenuScreen) string {
	var b strings.Builder
	var below func(parent string, depth int)
	seen := map[string]bool{}
	below = func(parent string, depth int) {
		for _, one := range menu {
			if text(one.Under) == parent && !seen[one.Id] {
				seen[one.Id] = true
				b.WriteString(strings.Repeat("  ", depth) + "- " + one.Name + "\n")
				below(one.Id, depth+1)
			}
		}
	}
	below("", 0)
	return strings.TrimRight(b.String(), "\n")
}

var agreementKinds = map[contracts.AgreementKind]string{
	contracts.AgreementKindOpenapi: "an API described with OpenAPI", contracts.AgreementKindProto: "an API described with Protocol Buffers",
	contracts.AgreementKindEvents: "messages", contracts.AgreementKindSharedTable: "a table that both use",
}

func agreementText(k knowledge, a contracts.Agreement) string {
	var b strings.Builder
	b.WriteString("**" + k.names[a.FromRepositoryId] + "** uses **" + k.names[a.ToRepositoryId] + "** through " + agreementKinds[a.Kind] + ".\n\n")
	b.WriteString("Described in `" + a.File + "`, version " + strconv.Itoa(a.Version) + ".\n")
	if names := orNone(a.Names); len(names) > 0 {
		b.WriteString("\n## What it is about\n\n- " + strings.Join(names, "\n- ") + "\n")
	}
	if len(a.Tests) > 0 {
		b.WriteString("\n## Its tests\n\n- `" + strings.Join(a.Tests, "`\n- `") + "`\n")
	}
	return strings.TrimSpace(b.String())
}

// foundIn is the place in a text where the words stand, or nothing.
func foundIn(content, words string) string {
	flat := strings.Join(strings.Fields(content), " ")
	at := strings.Index(strings.ToLower(flat), words)
	if at < 0 || at > len(flat) {
		return ""
	}
	// Some letters are longer in small than in capitals.
	from := utf8.RuneCountInString(strings.ToValidUTF8(flat[:at], ""))
	all := []rune(flat)
	begin, end := max(0, min(from, len(all))-24), min(len(all), from+foundSigns-24)
	place := string(all[begin:end])
	if begin > 0 {
		place = "…" + place
	}
	if end < len(all) {
		place += "…"
	}
	return place
}

// Knowledge are the folders and pages of an app, and what is missing.
func (s *Service) Knowledge(who access.Asker, appID, find string) (tree contracts.KnowledgeTree, err error) {
	st := s.looksAt(who.Person)
	k, err := st.knowledge(who, appID)
	if err != nil {
		return tree, err
	}
	pages, ideas, err := st.all(k)
	if err != nil {
		return tree, err
	}
	org, _, err := organisation(st)
	if err != nil {
		return tree, err
	}
	tree.Folders = append([]contracts.KnowledgeFolderLine{{
		Id: sharedFolder, Name: org.Name + " · shared", About: new("Agents in every app read these pages"), Shared: new(true), Holds: true,
	}}, alwaysThere...)
	tree.Folders = append(tree.Folders, ideas...)
	own, err := st.foldersOf(appID)
	if err != nil {
		return tree, err
	}
	for _, f := range own {
		line := contracts.KnowledgeFolderLine{Id: f.Id, Name: f.Name, Parent: &f.Parent, Revision: &f.Revision, Holds: true}
		if f.AppId == nil {
			line.Shared = new(true)
		}
		tree.Folders = append(tree.Folders, line)
	}
	tree.Pages = []contracts.PageLine{}
	words := strings.ToLower(strings.Join(strings.Fields(find), " "))
	for _, p := range pages {
		if words != "" && !strings.Contains(strings.ToLower(p.Title), words) {
			place := foundIn(p.text, words)
			if place == "" {
				continue
			}
			p.Found = &place
		}
		tree.Pages = append(tree.Pages, p.PageLine)
	}
	tree.Gaps, err = st.openGaps(appID)
	return tree, err
}

// Page is one page with what is known about it.
func (s *Service) Page(who access.Asker, appID, id string) (view contracts.PageView, err error) {
	st := s.looksAt(who.Person)
	k, page, pages, err := st.page(who, appID, id)
	if err != nil {
		return view, err
	}
	view = contracts.PageView{
		Line: page.PageLine, Text: page.text, Version: 1, Versions: []contracts.PageVersion{}, Comments: []contracts.PageComment{},
		Uses: []contracts.PageUse{}, Links: []contracts.PageLink{},
	}
	switch page.Kind {
	case contracts.PageKindWritten:
		own := k.pages[slices.IndexFunc(k.pages, func(p contracts.Page) bool { return p.Id == id })]
		view.Version, view.Versions, view.ReviewDate, view.Revision = own.Version, own.Versions, own.ReviewDate, &own.Revision
		if own.GapId != nil {
			if err := st.askedFor(who, *own.GapId, &view); err != nil {
				return view, err
			}
		}
	case contracts.PageKindAgreement:
		view.Version = k.agreements[slices.IndexFunc(k.agreements, func(a contracts.Agreement) bool { return a.Id == id })].Version
	case contracts.PageKindDocument:
		view.Version = k.documents[id].Version
		idea := k.ideas[slices.IndexFunc(k.ideas, func(i contracts.Idea) bool { return i.Id == *page.IdeaId })]
		view.Links = append(view.Links, contracts.PageLink{Kind: contracts.PageLinkKindIdea, Id: idea.Id, Title: string(idea.Number) + " " + idea.Title})
	}
	title := strings.ToLower(page.Title)
	for _, other := range pages {
		// A short name would be found everywhere.
		if other.Id != id && page.Kind == contracts.PageKindWritten && len([]rune(title)) >= 8 && strings.Contains(strings.ToLower(other.text), title) {
			view.Links = append(view.Links, contracts.PageLink{Kind: contracts.PageLinkKindPage, Id: other.Id, Title: other.Title})
		}
	}
	if view.Uses, err = st.usesOfPage(who, appID, id); err != nil {
		return view, err
	}
	comments, err := store.List[contracts.PageComment](st, ofPage(appID, id))
	for _, c := range comments {
		if !isTrue(c.Removed) {
			view.Comments = append(view.Comments, c)
		}
	}
	return view, err
}

func (s *step) page(who access.Asker, appID, id string) (k knowledge, page aPage, pages []aPage, err error) {
	if k, err = s.knowledge(who, appID); err != nil {
		return k, page, nil, err
	}
	if pages, _, err = s.all(k); err != nil {
		return k, page, nil, err
	}
	i := slices.IndexFunc(pages, func(p aPage) bool { return p.Id == id })
	if i < 0 {
		return k, page, nil, store.ErrNotFound
	}
	return k, pages[i], pages, nil
}

// askedFor names the work whose agents looked for a page before it was there.
func (s *step) askedFor(who access.Asker, gapID string, view *contracts.PageView) error {
	gap, err := store.Get[contracts.KnowledgeGap](s, gapID)
	if err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, one := range gap.Searches {
		if seen[one.ItemId] {
			continue
		}
		seen[one.ItemId] = true
		number, title, err := s.seenItem(who, one.ItemKind, one.ItemId)
		if err != nil {
			return err
		}
		if number != "" {
			view.Links = append(view.Links, contracts.PageLink{Kind: contracts.PageLinkKind(one.ItemKind), Id: one.ItemId, Title: number + " " + title})
		}
	}
	return nil
}

// seenItem is the number and the title of an item, or nothing when the person
// may not see it.
func (s *step) seenItem(who access.Asker, kind contracts.ItemKind, id string) (number, title string, err error) {
	if kind != contracts.ItemKindIdea && kind != contracts.ItemKindTicket {
		return "", "", nil
	}
	err = who.See(contracts.ObjectKind(kind), id)
	if access.Refused(err) || errors.Is(err, store.ErrNotFound) {
		return "", "", nil
	}
	if err != nil {
		return "", "", err
	}
	it, err := load(s, kind, id)
	if err != nil {
		return "", "", err
	}
	if it.idea != nil {
		return string(it.idea.Number), it.idea.Title, nil
	}
	return string(it.ticket.Number), it.ticket.Title, nil
}

// pageKey is the id under which something is kept about a page. The app makes
// some pages itself, one for each app.
func pageKey(appID, id string) string {
	if id == mapPage || id == screensPage {
		return id + ":" + appID
	}
	return id
}

func ofPage(appID, id string) store.Of {
	return store.Of{Kind: string(contracts.ObjectKindPage), ID: pageKey(appID, id)}
}

// Folders.

func (s *step) foldersOf(appID string) ([]contracts.KnowledgeFolder, error) {
	all, err := store.List[contracts.KnowledgeFolder](s, store.Of{})
	all = slices.DeleteFunc(all, func(f contracts.KnowledgeFolder) bool { return f.AppId != nil && *f.AppId != appID })
	slices.SortStableFunc(all, func(a, b contracts.KnowledgeFolder) int {
		return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return all, err
}

// checkFolder says whether a folder can stand where it should. It returns
// whether every app reads it.
func (s *step) checkFolder(appID string, folder *contracts.KnowledgeFolder) (shared bool, err error) {
	folder.Name = strings.Join(strings.Fields(cover(folder.Name)), " ")
	if folder.Name == "" || utf8.RuneCountInString(folder.Name) > mostFolderName {
		return false, invalid("Give the folder a short name.")
	}
	own, err := s.foldersOf(appID)
	if err != nil {
		return false, err
	}
	at, depth := folder.Parent, 1
	for {
		if at == folder.Id && at != "" {
			return false, refuse(contracts.ErrorCodeWrongStep, "A folder cannot stand in itself.")
		}
		if at == sharedFolder {
			shared = true
			break
		}
		if slices.ContainsFunc(alwaysThere, func(f contracts.KnowledgeFolderLine) bool { return f.Id == at && f.Holds }) {
			break
		}
		i := slices.IndexFunc(own, func(f contracts.KnowledgeFolder) bool { return f.Id == at })
		if i < 0 {
			return false, refuse(contracts.ErrorCodeWrongStep, "This folder is filled by the app. Choose another one.")
		}
		at = own[i].Parent
		if depth++; depth > mostFolders {
			return false, refuse(contracts.ErrorCodeWrongStep, "This is too deep. Choose a folder further up.")
		}
	}
	if slices.ContainsFunc(own, func(f contracts.KnowledgeFolder) bool {
		return f.Id != folder.Id && f.Parent == folder.Parent && strings.EqualFold(f.Name, folder.Name)
	}) {
		return false, refuse(contracts.ErrorCodeWrongStep, "There is already a folder “"+folder.Name+"” there. Choose another name.")
	}
	return shared, nil
}

// MakeFolder makes a folder in another one.
func (s *Service) MakeFolder(ctx context.Context, who access.Asker, appID string, body contracts.NewFolder) (contracts.KnowledgeTree, error) {
	return s.changesKnowledge(ctx, who, appID, contracts.EventCommandCreate, func(st *step) error {
		folder := contracts.KnowledgeFolder{Name: body.Name, Parent: body.Parent}
		shared, err := st.checkFolder(appID, &folder)
		if err != nil {
			return err
		}
		if !shared {
			folder.AppId = &appID
		}
		return st.save(&folder)
	})
}

// ChangeFolder renames or moves an own folder, with all that is in it.
func (s *Service) ChangeFolder(ctx context.Context, who access.Asker, appID, id string, body contracts.FolderChange) (contracts.KnowledgeTree, error) {
	return s.changesKnowledge(ctx, who, appID, contracts.EventCommandChange, func(st *step) error {
		folder, err := store.Get[contracts.KnowledgeFolder](st, id)
		if err != nil {
			return err
		}
		if folder.AppId != nil && *folder.AppId != appID {
			return store.ErrNotFound
		}
		if folder.Revision != body.Revision {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody else changed this folder in the meantime. Look at it again.")
		}
		folder.Name, folder.Parent = body.Name, body.Parent
		shared, err := st.checkFolder(appID, &folder)
		if err != nil {
			return err
		}
		if shared != (folder.AppId == nil) {
			return refuse(contracts.ErrorCodeWrongStep, "A folder stays with its app, or with all apps.")
		}
		return st.save(&folder)
	})
}

func (s *Service) changesKnowledge(ctx context.Context, who access.Asker, appID string, command contracts.EventCommand, do func(*step) error) (tree contracts.KnowledgeTree, err error) {
	if err = s.do(ctx, who.Person, command, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		return do(st)
	}); err != nil {
		return tree, err
	}
	return s.Knowledge(who, appID, "")
}

// Comments and drafts.

// CommentOnPage writes below a page. What is said about the document of an idea
// belongs into the idea.
func (s *Service) CommentOnPage(ctx context.Context, who access.Asker, appID, id string, body contracts.NewPageComment) (view contracts.PageView, err error) {
	if _, err = s.changesKnowledge(ctx, who, appID, contracts.EventCommandCreate, func(st *step) error {
		_, page, _, err := st.page(who, appID, id)
		if err != nil {
			return err
		}
		if page.Kind == contracts.PageKindDocument {
			return refuse(contracts.ErrorCodeWrongStep, "Comment on this text in its idea.")
		}
		words, err := said(body.Text, 5000, "Write a comment first.")
		if err != nil {
			return err
		}
		return st.save(&contracts.PageComment{PageId: pageKey(appID, id), PersonId: who.Person.Id, Text: words})
	}); err != nil {
		return view, err
	}
	return s.Page(who, appID, id)
}

// DeletePageComment takes an own comment away.
func (s *Service) DeletePageComment(ctx context.Context, who access.Asker, appID, id, commentID string) (view contracts.PageView, err error) {
	if _, err = s.changesKnowledge(ctx, who, appID, contracts.EventCommandChange, func(st *step) error {
		one, err := store.Get[contracts.PageComment](st, commentID)
		if err != nil {
			return err
		}
		if one.PageId != pageKey(appID, id) || isTrue(one.Removed) {
			return store.ErrNotFound
		}
		if one.PersonId != who.Person.Id {
			return refuse(contracts.ErrorCodeNotAllowed, "Only who wrote a comment can delete it.")
		}
		one.Removed = new(true)
		return st.save(&one)
	}); err != nil {
		return view, err
	}
	return s.Page(who, appID, id)
}

// AnswerPageDraft lets agents read what one of them wrote, or throws it away.
func (s *Service) AnswerPageDraft(ctx context.Context, who access.Asker, appID, id string, body contracts.PageDraftAnswer) (contracts.KnowledgeTree, error) {
	return s.changesKnowledge(ctx, who, appID, contracts.EventCommandDecide, func(st *step) error {
		page, err := store.Get[contracts.Page](st, id)
		if err != nil {
			return err
		}
		if isTrue(page.Removed) || page.AppId != nil && *page.AppId != appID {
			return store.ErrNotFound
		}
		if err := who.Need(contracts.FeatureKnowledge, contracts.LevelEdit, page.OwnerId == who.Person.Id); err != nil {
			return err
		}
		if page.Revision != body.Revision || page.State != contracts.PageStateInReview {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody else decided this in the meantime. Look at it again.")
		}
		if body.Accept {
			page.State = contracts.PageStateCurrent
			return st.save(&page)
		}
		page.Removed = new(true)
		if err := st.save(&page); err != nil || page.GapId == nil {
			return err
		}
		gap, err := store.Get[contracts.KnowledgeGap](st, *page.GapId)
		if err != nil {
			return err
		}
		gap.PageId, gap.MessageId = nil, nil
		return st.save(&gap)
	})
}

// commentedPages tells the owner of a page what was written below it.
func (s *Service) commentedPages(who access.Asker, since time.Time, add func(contracts.InboxNews) error) error {
	comments, err := store.List[contracts.PageComment](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, c := range comments {
		if isTrue(c.Removed) || c.PersonId == who.Person.Id || c.CreatedAt.Before(since) {
			continue
		}
		var title, appID, owner string
		id := c.PageId
		if kind, of, made := strings.Cut(c.PageId, ":"); made {
			app, err := store.Get[contracts.App](s.Store, of)
			if err != nil {
				return err
			}
			if kind == mapPage && app.Map != nil {
				id, title, appID, owner = mapPage, mapTitle, app.Id, app.Map.PersonId
			}
		} else if page, err := store.Get[contracts.Page](s.Store, c.PageId); err == nil {
			if !isTrue(page.Removed) {
				title, appID, owner = page.Title, text(page.AppId), page.OwnerId
			}
		} else if !errors.Is(err, store.ErrNotFound) {
			return err
		}
		if owner != who.Person.Id {
			continue
		}
		by, err := store.Get[contracts.Person](s.Store, c.PersonId)
		if err != nil {
			return err
		}
		if err := add(contracts.InboxNews{
			Kind: contracts.InboxNewsKindPageComment, At: c.CreatedAt, By: &by.Name, Why: &c.Text, AppId: optionalText(appID),
			Item: contracts.InboxItem{Kind: contracts.ObjectKindPage, Id: id, Title: title, AppId: optionalText(appID), OwnerId: &who.Person.Id},
		}); err != nil {
			return err
		}
	}
	return nil
}
