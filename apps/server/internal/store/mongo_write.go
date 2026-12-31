package store

import (
	"encoding/json"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func (t *mongoTx) insert(collection string, document bson.D) error {
	_, err := t.db.Collection(collection).InsertOne(t.ctx, document)
	return err
}

// put writes the fields of one record, and makes it if there is none.
func (t *mongoTx) put(collection string, id any, fields bson.D) error {
	_, err := t.db.Collection(collection).UpdateOne(t.ctx, bson.D{{Key: "_id", Value: id}},
		bson.D{{Key: "$set", Value: fields}}, options.UpdateOne().SetUpsert(true))
	return err
}

// next counts a counter up. Being part of the step, it leaves no gaps.
func (t *mongoTx) next(counter string) (int64, error) {
	var c struct {
		Value int64 `bson:"value"`
	}
	err := t.db.Collection("counters").FindOneAndUpdate(t.ctx, bson.D{{Key: "_id", Value: counter}},
		bson.D{{Key: "$inc", Value: bson.D{{Key: "value", Value: 1}}}},
		options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)).Decode(&c)
	return c.Value, err
}

func (t *mongoTx) NextNumber(counter string) (int, error) {
	n, err := t.next("number:" + counter)
	return int(n), err
}

func (t *mongoTx) Save(change Change) error {
	s, err := saving(t, change)
	if err != nil {
		return err
	}
	d := s.meta
	id := string(d.kind) + "/" + *d.id
	if s.old != nil {
		old := bson.D{{Key: "_id", Value: bson.D{{Key: "id", Value: *d.id}, {Key: "version", Value: s.oldVersion}}},
			{Key: "body", Value: string(s.old)}}
		if err := t.insert("oldDocuments", old); err != nil {
			return err
		}
	}
	fields := bson.D{
		{Key: "kind", Value: string(d.kind)}, {Key: "revision", Value: *d.revision},
		{Key: "itemKind", Value: d.of.Kind}, {Key: "itemId", Value: d.of.ID}, {Key: "body", Value: string(s.body)},
	}
	if s.isNew {
		// The place in the list, which is the order of making.
		place, err := t.next("objects")
		if err != nil {
			return err
		}
		fields = append(fields, bson.E{Key: "seq", Value: place})
	}
	if err := t.put("objects", id, fields); err != nil {
		return err
	}
	body, err := json.Marshal(s.event)
	if err != nil {
		return err
	}
	number, err := t.next("events")
	if err != nil {
		return err
	}
	return t.insert("events", bson.D{
		{Key: "_id", Value: number}, {Key: "object", Value: string(d.kind)}, {Key: "id", Value: *d.id}, {Key: "body", Value: string(body)},
		{Key: "activity", Value: isActivity(s.event)},
	})
}

func (t *mongoTx) KeepCommand(commandID string, r contracts.Received) error {
	answer, err := json.Marshal(r.Answer)
	if err != nil {
		return err
	}
	return t.insert("commands", bson.D{
		{Key: "_id", Value: bson.D{{Key: "actor", Value: r.ActorId}, {Key: "command", Value: commandID}}},
		{Key: "command", Value: string(r.Command)}, {Key: "content", Value: r.Content}, {Key: "answer", Value: answer},
	})
}

func (t *mongoTx) SetSession(tokenHash []byte, personID string) error {
	return t.put("sessions", personID, bson.D{{Key: "hash", Value: tokenHash}})
}

func (t *mongoTx) SetJobToken(jobID string, tokenHash []byte) error {
	return t.put("jobTokens", jobID, bson.D{{Key: "hash", Value: tokenHash}})
}

func (t *mongoTx) KeepReport(jobID string, delivery int, body []byte) error {
	return t.insert("reports", bson.D{{Key: "_id", Value: reportKey(jobID, delivery)}, {Key: "body", Value: string(body)}})
}

func (t *mongoTx) AddTimer(timer Timer) error {
	fields := append(timerKey(timer.Kind, timer.ID), bson.E{Key: "due", Value: timer.Due.UnixNano()})
	return t.put("timers", timerKey(timer.Kind, timer.ID), fields)
}

func (t *mongoTx) RemoveTimer(kind, id string) error {
	_, err := t.db.Collection("timers").DeleteOne(t.ctx, bson.D{{Key: "_id", Value: timerKey(kind, id)}})
	return err
}
