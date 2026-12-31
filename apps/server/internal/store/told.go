package store

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// What a person was told on one way, such as by email, so that they never hear
// the same twice. A key names what it was about.

func (r reader) Told(personID, way string) (map[string]time.Time, error) {
	rows, err := r.q.Query(`SELECT key, at FROM told WHERE person_id = ? AND way = ?`, personID, way)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	told := map[string]time.Time{}
	for rows.Next() {
		var key string
		var at int64
		if err := rows.Scan(&key, &at); err != nil {
			return nil, err
		}
		told[key] = time.Unix(0, at)
	}
	return told, rows.Err()
}

func (t *tx) Tell(personID, way, key string, at time.Time) error {
	return t.exec(`INSERT INTO told (person_id, way, key, at) VALUES (?, ?, ?, ?)
		ON CONFLICT (person_id, way, key) DO UPDATE SET at = excluded.at`, personID, way, key, at.UnixNano())
}

func (t *tx) Untell(personID, way, key string) error {
	return t.exec(`DELETE FROM told WHERE person_id = ? AND way = ? AND key = ?`, personID, way, key)
}

func toldKey(personID, way, key string) bson.D {
	return bson.D{{Key: "person", Value: personID}, {Key: "way", Value: way}, {Key: "key", Value: key}}
}

func (r mongoReader) Told(personID, way string) (map[string]time.Time, error) {
	found, err := r.db.Collection("told").Find(r.ctx, bson.D{{Key: "person", Value: personID}, {Key: "way", Value: way}}, options.Find())
	if err != nil {
		return nil, err
	}
	var all []struct {
		Key string `bson:"key"`
		At  int64  `bson:"at"`
	}
	if err := found.All(r.ctx, &all); err != nil {
		return nil, err
	}
	told := map[string]time.Time{}
	for _, one := range all {
		told[one.Key] = time.Unix(0, one.At)
	}
	return told, nil
}

func (t *mongoTx) Tell(personID, way, key string, at time.Time) error {
	id := toldKey(personID, way, key)
	return t.put("told", id, append(toldKey(personID, way, key), bson.E{Key: "at", Value: at.UnixNano()}))
}

func (t *mongoTx) Untell(personID, way, key string) error {
	_, err := t.db.Collection("told").DeleteOne(t.ctx, bson.D{{Key: "_id", Value: toldKey(personID, way, key)}})
	return err
}
