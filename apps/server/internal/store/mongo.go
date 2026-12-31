package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
	"go.mongodb.org/mongo-driver/v2/mongo/readconcern"
	"go.mongodb.org/mongo-driver/v2/mongo/writeconcern"
)

// The database for a team that shares one. It has to be a replica set, of one
// node or more, because a step is one transaction.
//
// No code here changes or removes an event or an old version of a document.
// The database itself does not enforce that: whoever may write to it can.

type mongoReader struct {
	db *mongo.Database
	// ctx carries the transaction of a step.
	ctx context.Context
}

type mongoTx struct{ mongoReader }

type mongoStore struct {
	mongoReader
	client  *mongo.Client
	writing sync.Mutex
	mu      sync.Mutex
	changed chan struct{}
}

// OpenMongo opens the database of that name on the server at the address.
func OpenMongo(ctx context.Context, address, name string) (Store, error) {
	opts := options.Client().ApplyURI(address).SetReadConcern(readconcern.Majority()).SetWriteConcern(writeconcern.Majority())
	// The error of a wrong address may repeat it, with the password in it.
	if opts.Validate() != nil {
		return nil, errors.New("the database address is not valid")
	}
	client, err := mongo.Connect(opts)
	if err != nil {
		return nil, fmt.Errorf("connecting to the database: %w", err)
	}
	d := &mongoStore{mongoReader: mongoReader{client.Database(name), context.Background()}, client: client, changed: make(chan struct{})}
	for collection, keys := range map[string]bson.D{
		"objects": {{Key: "kind", Value: 1}, {Key: "itemKind", Value: 1}, {Key: "itemId", Value: 1}, {Key: "seq", Value: 1}},
		"events":  {{Key: "object", Value: 1}, {Key: "id", Value: 1}},
		"timers":  {{Key: "due", Value: 1}},
	} {
		if _, err := d.db.Collection(collection).Indexes().CreateOne(ctx, mongo.IndexModel{Keys: keys}); err != nil {
			_ = client.Disconnect(ctx)
			return nil, fmt.Errorf("preparing the database: %w", err)
		}
	}
	// The record that every step writes first is there before the first step.
	_, err = d.db.Collection("counters").UpdateOne(ctx, bson.D{{Key: "_id", Value: "steps"}},
		bson.D{{Key: "$setOnInsert", Value: bson.D{{Key: "value", Value: 0}}}}, options.UpdateOne().SetUpsert(true))
	if err != nil {
		_ = client.Disconnect(ctx)
		return nil, fmt.Errorf("preparing the database: %w", err)
	}
	return d, nil
}

func (d *mongoStore) Close() error { return d.client.Disconnect(context.Background()) }

// Changed tells about the steps of this process only.
func (d *mongoStore) Changed() <-chan struct{} {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.changed
}

func (d *mongoStore) Step(ctx context.Context, do func(Tx) error) error {
	d.writing.Lock()
	defer d.writing.Unlock()
	session, err := d.client.StartSession()
	if err != nil {
		return err
	}
	defer session.EndSession(context.Background())
	inside := mongo.NewSessionContext(ctx, session)
	t := &mongoTx{mongoReader{d.db, inside}}

	// Every step writes the same record first, so steps of different processes
	// happen one after the other. Only up to here is it safe to try again:
	// nothing of the step has run yet.
	start := time.Now()
	for {
		if err := session.StartTransaction(options.Transaction().SetReadConcern(readconcern.Snapshot())); err != nil {
			return err
		}
		_, err := t.next("steps")
		if err == nil {
			break
		}
		_ = session.AbortTransaction(context.Background())
		var labeled mongo.LabeledError
		if !errors.As(err, &labeled) || !labeled.HasErrorLabel("TransientTransactionError") || time.Since(start) > 10*time.Second {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(5 * time.Millisecond):
		}
	}
	committed := false
	defer func() {
		if !committed {
			_ = session.AbortTransaction(context.Background())
		}
	}()
	if err := do(t); err != nil {
		return err
	}
	// The same commit may be asked for again when its answer got lost.
	for range 3 {
		err = session.CommitTransaction(ctx)
		var labeled mongo.LabeledError
		if !errors.As(err, &labeled) || !labeled.HasErrorLabel("UnknownTransactionCommitResult") {
			break
		}
	}
	committed = true
	if err != nil {
		return err
	}

	d.mu.Lock()
	defer d.mu.Unlock()
	close(d.changed)
	d.changed = make(chan struct{})
	return nil
}

// record is a stored JSON text.
type record struct {
	Number int64  `bson:"_id"`
	Body   string `bson:"body"`
}

// one reads one record into value and says whether there is one.
func (r mongoReader) one(collection string, id any, value any) (bool, error) {
	err := r.db.Collection(collection).FindOne(r.ctx, bson.D{{Key: "_id", Value: id}}).Decode(value)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return false, nil
	}
	return err == nil, err
}

func all[T any](r mongoReader, collection string, filter, order bson.D, limit int) ([]T, error) {
	found, err := r.db.Collection(collection).Find(r.ctx, filter, options.Find().SetSort(order).SetLimit(int64(limit)))
	if err != nil {
		return nil, err
	}
	var list []T
	return list, found.All(r.ctx, &list)
}

type stored struct {
	Body string `bson:"body"`
}

func (r mongoReader) Object(kind contracts.ObjectKind, id string) ([]byte, error) {
	var o stored
	found, err := r.one("objects", string(kind)+"/"+id, &o)
	if err == nil && !found {
		err = ErrNotFound
	}
	return []byte(o.Body), err
}

func (r mongoReader) Objects(kind contracts.ObjectKind, of Of) ([][]byte, error) {
	filter := bson.D{{Key: "kind", Value: string(kind)}}
	if of != (Of{}) {
		filter = append(filter, bson.E{Key: "itemKind", Value: of.Kind}, bson.E{Key: "itemId", Value: of.ID})
	}
	list, err := all[stored](r, "objects", filter, bson.D{{Key: "seq", Value: 1}}, 0)
	var bodies [][]byte
	for _, o := range list {
		bodies = append(bodies, []byte(o.Body))
	}
	return bodies, err
}

func (r mongoReader) events(filter bson.D, limit int) ([]contracts.Event, error) {
	return r.eventsBy(filter, 1, limit)
}

func (r mongoReader) eventsBy(filter bson.D, order, limit int) ([]contracts.Event, error) {
	list, err := all[record](r, "events", filter, bson.D{{Key: "_id", Value: order}}, limit)
	if err != nil {
		return nil, err
	}
	events := []contracts.Event{}
	for _, item := range list {
		var event contracts.Event
		if err := json.Unmarshal([]byte(item.Body), &event); err != nil {
			return nil, err
		}
		event.Number = item.Number
		events = append(events, event)
	}
	return events, nil
}

func (r mongoReader) Events(after int64, limit int) ([]contracts.Event, error) {
	// To the database a limit of zero means none, and less than zero one batch.
	if limit == 0 {
		return []contracts.Event{}, nil
	}
	return r.events(bson.D{{Key: "_id", Value: bson.D{{Key: "$gt", Value: after}}}}, max(limit, 0))
}

func (r mongoReader) History(kind contracts.ObjectKind, id string) ([]contracts.Event, error) {
	return r.events(bson.D{{Key: "object", Value: string(kind)}, {Key: "id", Value: id}}, 0)
}

func (r mongoReader) Activity(before int64, limit int) ([]contracts.Event, error) {
	if limit <= 0 {
		return []contracts.Event{}, nil
	}
	return r.eventsBy(bson.D{{Key: "activity", Value: true}, {Key: "_id", Value: bson.D{{Key: "$lt", Value: before}}}}, -1, limit)
}

func (r mongoReader) Latest() (int64, error) {
	list, err := all[record](r, "events", bson.D{}, bson.D{{Key: "_id", Value: -1}}, 1)
	if len(list) == 0 {
		return 0, err
	}
	return list[0].Number, err
}

type mongoCommand struct {
	Command string `bson:"command"`
	Content string `bson:"content"`
	Answer  []byte `bson:"answer"`
}

func (r mongoReader) Command(actorID, commandID string) (contracts.Received, bool, error) {
	received := contracts.Received{ActorId: actorID}
	var c mongoCommand
	found, err := r.one("commands", bson.D{{Key: "actor", Value: actorID}, {Key: "command", Value: commandID}}, &c)
	if !found || err != nil {
		return received, false, err
	}
	received.Command, received.Content = contracts.CommandName(c.Command), c.Content
	return received, true, json.Unmarshal(c.Answer, &received.Answer)
}

type mongoSecret struct {
	ID   string `bson:"_id"`
	Hash []byte `bson:"hash"`
}

func (r mongoReader) SessionPerson(tokenHash []byte) (string, bool, error) {
	list, err := all[mongoSecret](r, "sessions", bson.D{{Key: "hash", Value: tokenHash}}, bson.D{}, 1)
	if len(list) == 0 {
		return "", false, err
	}
	return list[0].ID, err == nil, err
}

func (r mongoReader) JobToken(jobID string) ([]byte, error) {
	var secret mongoSecret
	_, err := r.one("jobTokens", jobID, &secret)
	return secret.Hash, err
}

func reportKey(jobID string, delivery int) bson.D {
	return bson.D{{Key: "job", Value: jobID}, {Key: "delivery", Value: delivery}}
}

func (r mongoReader) Report(jobID string, delivery int) ([]byte, error) {
	var o stored
	found, err := r.one("reports", reportKey(jobID, delivery), &o)
	if !found {
		return nil, err
	}
	return []byte(o.Body), err
}

func (r mongoReader) OldDocuments(id string) ([][]byte, error) {
	key := func(version int) bson.D { return bson.D{{Key: "id", Value: id}, {Key: "version", Value: version}} }
	filter := bson.D{{Key: "_id", Value: bson.D{{Key: "$gte", Value: key(0)}, {Key: "$lte", Value: key(math.MaxInt32)}}}}
	list, err := all[stored](r, "oldDocuments", filter, bson.D{{Key: "_id", Value: -1}}, 0)
	var bodies [][]byte
	for _, o := range list {
		bodies = append(bodies, []byte(o.Body))
	}
	return bodies, err
}

func timerKey(kind, id string) bson.D {
	return bson.D{{Key: "kind", Value: kind}, {Key: "id", Value: id}}
}

type mongoTimer struct {
	Kind string `bson:"kind"`
	ID   string `bson:"id"`
	Due  int64  `bson:"due"`
}

func (r mongoReader) HasTimer(kind, id string) (bool, error) {
	var timer mongoTimer
	return r.one("timers", timerKey(kind, id), &timer)
}

func (r mongoReader) DueTimers(at time.Time, limit int) ([]Timer, error) {
	list, err := all[mongoTimer](r, "timers", bson.D{{Key: "due", Value: bson.D{{Key: "$lte", Value: at.UnixNano()}}}},
		bson.D{{Key: "due", Value: 1}, {Key: "kind", Value: 1}, {Key: "id", Value: 1}}, limit)
	var timers []Timer
	for _, t := range list {
		timers = append(timers, Timer{Kind: t.Kind, ID: t.ID, Due: time.Unix(0, t.Due).UTC()})
	}
	return timers, err
}
