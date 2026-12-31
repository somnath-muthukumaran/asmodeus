package store

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
	"go.mongodb.org/mongo-driver/v2/mongo/readconcern"
)

const (
	numberPrefix = "number:"
	// fillAtOnce is how many entries of a copy go in together.
	fillAtOnce = 200
)

var mongoCollections = []string{"objects", "events", "commands", "counters", "oldDocuments", "reports", "timers", "told", "sessions", "signIns", "jobTokens"}

func (d *mongoStore) Copy(ctx context.Context, each func(Record) error) error {
	session, err := d.client.StartSession(options.Session().SetSnapshot(true))
	if err != nil {
		return err
	}
	defer session.EndSession(context.Background())
	inside := mongo.NewSessionContext(ctx, session)
	// A snapshot has its own way of reading.
	db := d.client.Database(d.db.Name(), options.Database().SetReadConcern(readconcern.Snapshot()))
	for _, table := range []string{tableObjects, tableEvents, tableCommands, tableCounters, tableOldDocuments, tableReports, tableTimers, tableTold} {
		order := bson.D{{Key: "_id", Value: 1}}
		if table == tableObjects {
			order = bson.D{{Key: "seq", Value: 1}}
		}
		found, err := db.Collection(table).Find(inside, bson.D{}, options.Find().SetSort(order).SetAllowDiskUse(true))
		if err != nil {
			return err
		}
		for found.Next(inside) {
			record, skip, err := recordOf(table, found.Current)
			if err == nil && !skip {
				err = each(record)
			}
			if err != nil {
				return errors.Join(err, found.Close(context.Background()))
			}
		}
		if err := errors.Join(found.Err(), found.Close(context.Background())); err != nil {
			return err
		}
	}
	return nil
}

// recordOf reads an entry. skip is for the counters of this database, which
// follow from the rest.
func recordOf(table string, raw bson.Raw) (r Record, skip bool, err error) {
	r = Record{Table: table}
	var o struct {
		ID       bson.RawValue `bson:"_id"`
		Kind     string        `bson:"kind"`
		ItemKind string        `bson:"itemKind"`
		ItemID   string        `bson:"itemId"`
		Revision int64         `bson:"revision"`
		Command  string        `bson:"command"`
		Content  string        `bson:"content"`
		Answer   []byte        `bson:"answer"`
		Value    int64         `bson:"value"`
		Due      int64         `bson:"due"`
		At       int64         `bson:"at"`
		Person   string        `bson:"person"`
		Way      string        `bson:"way"`
		Key      string        `bson:"key"`
		Body     string        `bson:"body"`
	}
	if err := bson.Unmarshal(raw, &o); err != nil {
		return r, false, err
	}
	var id struct {
		ID       string `bson:"id"`
		Kind     string `bson:"kind"`
		Version  int64  `bson:"version"`
		Actor    string `bson:"actor"`
		Command  string `bson:"command"`
		Job      string `bson:"job"`
		Delivery int64  `bson:"delivery"`
	}
	if o.ID.Type == bson.TypeEmbeddedDocument {
		if err := o.ID.Unmarshal(&id); err != nil {
			return r, false, err
		}
	}
	r.Body = o.Body
	switch table {
	case tableObjects:
		r.Keys = []string{o.Kind, strings.TrimPrefix(o.ID.StringValue(), o.Kind+"/"), o.ItemKind, o.ItemID}
		r.Count = o.Revision
	case tableEvents:
		r.Count = o.ID.AsInt64()
	case tableCommands:
		r.Keys, r.Body = []string{id.Actor, id.Command, o.Command, o.Content}, string(o.Answer)
	case tableCounters:
		name, counts := strings.CutPrefix(o.ID.StringValue(), numberPrefix)
		r.Keys, r.Count = []string{name}, o.Value
		return r, !counts, nil
	case tableOldDocuments:
		r.Keys, r.Count = []string{id.ID}, id.Version
	case tableReports:
		r.Keys, r.Count = []string{id.Job}, id.Delivery
	case tableTimers:
		r.Keys, r.Count = []string{id.Kind, id.ID}, o.Due
	case tableTold:
		r.Keys, r.Count = []string{o.Person, o.Way, o.Key}, o.At
	}
	return r, false, nil
}

func (r mongoReader) Empty() (bool, error) {
	for _, name := range []string{"objects", "events"} {
		count, err := r.db.Collection(name).CountDocuments(r.ctx, bson.D{}, options.Count().SetLimit(1))
		if err != nil || count > 0 {
			return false, err
		}
	}
	return true, nil
}

// Fill does not go in as one step, because a step of this database may not take
// as long as a large copy does. What broke off is taken out again.
func (d *mongoStore) Fill(ctx context.Context, next func() (Record, bool, error)) (err error) {
	d.writing.Lock()
	defer d.writing.Unlock()
	if empty, err := d.Empty(); err != nil {
		return err
	} else if !empty {
		return ErrNotEmpty
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, d.clear(context.WithoutCancel(ctx)))
		}
	}()
	waiting := map[string][]any{}
	send := func(table string) error {
		if len(waiting[table]) == 0 {
			return nil
		}
		_, err := d.db.Collection(table).InsertMany(ctx, waiting[table])
		waiting[table] = nil
		return err
	}
	var place, last int64
	for {
		r, more, err := next()
		if err != nil {
			return err
		}
		if !more {
			break
		}
		if err := r.check(); err != nil {
			return err
		}
		if r.Table == tableObjects {
			place++
		}
		if r.Table == tableEvents {
			last = max(last, r.Count)
		}
		document, err := documentOf(r, place)
		if err != nil {
			return err
		}
		waiting[r.Table] = append(waiting[r.Table], document)
		if len(waiting[r.Table]) == fillAtOnce {
			if err := send(r.Table); err != nil {
				return err
			}
		}
	}
	for table := range keysOf {
		if err := send(table); err != nil {
			return err
		}
	}
	for name, value := range map[string]int64{"objects": place, "events": last} {
		_, err := d.db.Collection("counters").UpdateOne(ctx, bson.D{{Key: "_id", Value: name}},
			bson.D{{Key: "$set", Value: bson.D{{Key: "value", Value: value}}}}, options.UpdateOne().SetUpsert(true))
		if err != nil {
			return err
		}
	}
	d.tellChanged()
	return nil
}

func documentOf(r Record, place int64) (bson.D, error) {
	e := func(key string, value any) bson.E { return bson.E{Key: key, Value: value} }
	switch r.Table {
	case tableObjects:
		return bson.D{e("_id", r.Keys[0]+"/"+r.Keys[1]), e("kind", r.Keys[0]), e("revision", r.Count),
			e("itemKind", r.Keys[2]), e("itemId", r.Keys[3]), e("body", r.Body), e("seq", place)}, nil
	case tableEvents:
		var event contracts.Event
		if err := json.Unmarshal([]byte(r.Body), &event); err != nil {
			return nil, err
		}
		return bson.D{e("_id", r.Count), e("object", string(event.Object)), e("id", event.Id), e("body", r.Body), e("activity", isActivity(event))}, nil
	case tableCommands:
		return bson.D{e("_id", bson.D{e("actor", r.Keys[0]), e("command", r.Keys[1])}), e("command", r.Keys[2]), e("content", r.Keys[3]),
			e("answer", []byte(r.Body))}, nil
	case tableCounters:
		return bson.D{e("_id", numberPrefix+r.Keys[0]), e("value", r.Count)}, nil
	case tableOldDocuments:
		// The questions name the version as the plain number that a step writes.
		return bson.D{e("_id", bson.D{e("id", r.Keys[0]), e("version", int(r.Count))}), e("body", r.Body)}, nil
	case tableReports:
		return bson.D{e("_id", reportKey(r.Keys[0], int(r.Count))), e("body", r.Body)}, nil
	case tableTimers:
		key := timerKey(r.Keys[0], r.Keys[1])
		return append(bson.D{e("_id", key)}, append(timerKey(r.Keys[0], r.Keys[1]), e("due", r.Count))...), nil
	}
	key := toldKey(r.Keys[0], r.Keys[1], r.Keys[2])
	return append(bson.D{e("_id", key)}, append(toldKey(r.Keys[0], r.Keys[1], r.Keys[2]), e("at", r.Count))...), nil
}

func (d *mongoStore) Clear(ctx context.Context) error {
	d.writing.Lock()
	defer d.writing.Unlock()
	if err := d.clear(ctx); err != nil {
		return err
	}
	d.tellChanged()
	return nil
}

func (d *mongoStore) clear(ctx context.Context) error {
	for _, name := range mongoCollections {
		all := bson.D{}
		if name == "counters" {
			all = bson.D{{Key: "_id", Value: bson.D{{Key: "$ne", Value: "steps"}}}}
		}
		if _, err := d.db.Collection(name).DeleteMany(ctx, all); err != nil {
			return err
		}
	}
	return nil
}
