package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

// Session is one computer on which a person is signed in.
type Session struct {
	ID        string `json:"id"`
	PersonID  string `json:"personId"`
	TokenHash []byte `json:"tokenHash"`
	Computer  string `json:"computer"`
	// Local is the session of the app on the computer of the server. It needs
	// no sign-in, and each start of the app makes it anew.
	Local      bool      `json:"local"`
	SignedInAt time.Time `json:"signedInAt"`
	UsedAt     time.Time `json:"usedAt"`
}

// SignIn is a sign-in that somebody began. Of what it takes to finish it, only
// hashes are kept.
type SignIn struct {
	ID         string `json:"id"`
	SecretHash []byte `json:"secretHash"`
	// LinkHash is set as soon as there is a link that leads back to the app.
	LinkHash []byte `json:"linkHash,omitempty"`
	Way      string `json:"way"`
	// Email is where a link was sent, or else the address that was proven.
	Email    string `json:"email"`
	Computer string `json:"computer"`
	// Verifier ties the answer of GitHub or the company to this sign-in.
	Verifier string    `json:"verifier,omitempty"`
	Started  time.Time `json:"started"`
	Used     bool      `json:"used"`
}

func decoded[T any](body string) (value T, found bool, err error) {
	err = json.Unmarshal([]byte(body), &value)
	return value, err == nil, err
}

func (r reader) one(query string, args ...any) (body string, found bool, err error) {
	err = r.q.QueryRow(query, args...).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return body, err == nil, err
}

func (r reader) Session(tokenHash []byte) (Session, bool, error) {
	body, found, err := r.one(`SELECT body FROM sessions WHERE token_hash = ?`, tokenHash)
	if !found {
		return Session{}, false, err
	}
	return decoded[Session](body)
}

func (r reader) Sessions(personID string) ([]Session, error) {
	rows, err := r.q.Query(`SELECT body FROM sessions WHERE person_id = ? ORDER BY rowid`, personID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var list []Session
	for rows.Next() {
		var body string
		if err := rows.Scan(&body); err != nil {
			return nil, err
		}
		one, _, err := decoded[Session](body)
		if err != nil {
			return nil, err
		}
		list = append(list, one)
	}
	return list, rows.Err()
}

func (r reader) SignIn(id string) (SignIn, bool, error) {
	body, found, err := r.one(`SELECT body FROM sign_ins WHERE id = ?`, id)
	if !found {
		return SignIn{}, false, err
	}
	return decoded[SignIn](body)
}

func (r reader) SignInsOf(email string, since time.Time) (count int, err error) {
	err = r.q.QueryRow(`SELECT COUNT(*) FROM sign_ins WHERE email = ? AND started > ?`, email, since.UnixNano()).Scan(&count)
	return count, err
}

func (t *tx) KeepSession(s Session) error {
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return t.exec(`INSERT INTO sessions (id, token_hash, person_id, body) VALUES (?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET token_hash = excluded.token_hash, person_id = excluded.person_id, body = excluded.body`,
		s.ID, s.TokenHash, s.PersonID, string(body))
}

func (t *tx) EndSession(id string) error { return t.exec(`DELETE FROM sessions WHERE id = ?`, id) }

func (t *tx) KeepSignIn(s SignIn) error {
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return t.exec(`INSERT INTO sign_ins (id, email, started, body) VALUES (?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET email = excluded.email, started = excluded.started, body = excluded.body`,
		s.ID, s.Email, s.Started.UnixNano(), string(body))
}

func (t *tx) ForgetSignIns(before time.Time) error {
	return t.exec(`DELETE FROM sign_ins WHERE started < ?`, before.UnixNano())
}

func (r mongoReader) Session(tokenHash []byte) (Session, bool, error) {
	list, err := all[stored](r, "sessions", bson.D{{Key: "hash", Value: tokenHash}}, bson.D{}, 1)
	if err != nil || len(list) == 0 {
		return Session{}, false, err
	}
	return decoded[Session](list[0].Body)
}

func (r mongoReader) Sessions(personID string) ([]Session, error) {
	kept, err := all[stored](r, "sessions", bson.D{{Key: "person", Value: personID}}, bson.D{{Key: "since", Value: 1}, {Key: "_id", Value: 1}}, 0)
	if err != nil {
		return nil, err
	}
	var list []Session
	for _, one := range kept {
		session, _, err := decoded[Session](one.Body)
		if err != nil {
			return nil, err
		}
		list = append(list, session)
	}
	return list, nil
}

func (r mongoReader) SignIn(id string) (SignIn, bool, error) {
	var kept stored
	found, err := r.one("signIns", id, &kept)
	if !found {
		return SignIn{}, false, err
	}
	return decoded[SignIn](kept.Body)
}

func (r mongoReader) SignInsOf(email string, since time.Time) (int, error) {
	count, err := r.db.Collection("signIns").CountDocuments(r.ctx, bson.D{{Key: "email", Value: email},
		{Key: "started", Value: bson.D{{Key: "$gt", Value: since.UnixNano()}}}})
	return int(count), err
}

func (t *mongoTx) KeepSession(s Session) error {
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return t.put("sessions", s.ID, bson.D{{Key: "hash", Value: s.TokenHash}, {Key: "person", Value: s.PersonID},
		{Key: "since", Value: s.SignedInAt.UnixNano()}, {Key: "body", Value: string(body)}})
}

func (t *mongoTx) EndSession(id string) error {
	_, err := t.db.Collection("sessions").DeleteOne(t.ctx, bson.D{{Key: "_id", Value: id}})
	return err
}

func (t *mongoTx) KeepSignIn(s SignIn) error {
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return t.put("signIns", s.ID, bson.D{{Key: "email", Value: s.Email}, {Key: "started", Value: s.Started.UnixNano()},
		{Key: "body", Value: string(body)}})
}

func (t *mongoTx) ForgetSignIns(before time.Time) error {
	_, err := t.db.Collection("signIns").DeleteMany(t.ctx, bson.D{{Key: "started", Value: bson.D{{Key: "$lt", Value: before.UnixNano()}}}})
	return err
}
