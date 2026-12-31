package store

import (
	"encoding/json"
	"fmt"
	"reflect"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// description is what the store needs to know about an object.
type description struct {
	kind     contracts.ObjectKind
	id       *string
	revision *int
	created  *time.Time
	updated  *time.Time
	// state is empty for objects without a state.
	state   string
	machine contracts.StateObject
	version int
	of      Of
}

func describe(object any) (description, error) {
	var d description
	switch o := object.(type) {
	case *contracts.Person:
		d = description{kind: contracts.ObjectKindPerson, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt}
	case *contracts.App:
		d = description{kind: contracts.ObjectKindApp, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt}
	case *contracts.Repository:
		d = description{kind: contracts.ObjectKindRepository, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt}
	case *contracts.Idea:
		d = description{kind: contracts.ObjectKindIdea, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectIdea}
	case *contracts.Ticket:
		d = description{kind: contracts.ObjectKindTicket, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectTicket}
	case *contracts.Task:
		d = description{kind: contracts.ObjectKindTask, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectTask, of: Of{string(contracts.ItemKindTicket), o.TicketId}}
	case *contracts.Check:
		d = description{kind: contracts.ObjectKindCheck, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectCheck, of: Of{string(contracts.ItemKindTicket), o.TicketId}}
	case *contracts.Release:
		d = description{kind: contracts.ObjectKindRelease, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectRelease}
	case *contracts.Document:
		d = description{kind: contracts.ObjectKindDocument, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectDocument, version: o.Version, of: Of{string(o.ItemKind), o.ItemId}}
	case *contracts.DocumentComment:
		d = description{kind: contracts.ObjectKindDocumentComment, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindDocument), o.DocumentId}}
	case *contracts.Suggestion:
		d = description{kind: contracts.ObjectKindSuggestion, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindDocument), o.DocumentId}}
	case *contracts.Decision:
		d = description{kind: contracts.ObjectKindDecision, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectDecision, of: Of{string(o.ItemKind), o.ItemId}}
	case *contracts.StageRun:
		d = description{kind: contracts.ObjectKindStageRun, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectStageRun, of: Of{string(o.ItemKind), o.ItemId}}
	case *contracts.Job:
		d = description{kind: contracts.ObjectKindJob, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindStageRun), o.StageRunId}}
	case *contracts.Chat:
		d = description{kind: contracts.ObjectKindChat, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindPerson), o.PersonId}}
	case *contracts.Message:
		d = description{kind: contracts.ObjectKindMessage, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindChat), o.ChatId}}
	case *contracts.Attachment:
		d = description{kind: contracts.ObjectKindAttachment, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(o.ItemKind), o.ItemId}}
	case *contracts.Organisation:
		d = description{kind: contracts.ObjectKindOrganisation, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt}
	case *contracts.Agreement:
		d = description{kind: contracts.ObjectKindAgreement, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindRepository), o.FromRepositoryId}}
	case *contracts.Screen:
		d = description{kind: contracts.ObjectKindScreen, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectScreen, version: o.Version,
			of: Of{string(contracts.ObjectKindRepository), o.RepositoryId}}
	case *contracts.ScreenComment:
		d = description{kind: contracts.ObjectKindScreenComment, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindScreen), o.ScreenId}}
	case *contracts.Drawing:
		d = description{kind: contracts.ObjectKindDrawing, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindApp), o.AppId}}
	case *contracts.Agent:
		d = description{kind: contracts.ObjectKindAgent, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindApp), o.AppId}}
	case *contracts.Skill:
		d = description{kind: contracts.ObjectKindSkill, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindApp), o.AppId}}
	case *contracts.Page:
		d = description{kind: contracts.ObjectKindPage, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			state: string(o.State), machine: contracts.StateObjectPage}
	case *contracts.PageComment:
		d = description{kind: contracts.ObjectKindPageComment, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindPage), o.PageId}}
	case *contracts.KnowledgeFolder:
		d = description{kind: contracts.ObjectKindKnowledgeFolder, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt}
	case *contracts.KnowledgeGap:
		d = description{kind: contracts.ObjectKindKnowledgeGap, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindApp), o.AppId}}
	case *contracts.CostLine:
		d = description{kind: contracts.ObjectKindCostLine, id: &o.Id, revision: &o.Revision, created: &o.CreatedAt, updated: &o.UpdatedAt,
			of: Of{string(contracts.ObjectKindJob), o.JobId}}
	default:
		return d, fmt.Errorf("the store does not keep %T", object)
	}
	return d, nil
}

// decodeAs reads JSON into a new value of the type that like points to.
func decodeAs(like any, body []byte) (any, error) {
	object := reflect.New(reflect.TypeOf(like).Elem()).Interface()
	return object, json.Unmarshal(body, object)
}
