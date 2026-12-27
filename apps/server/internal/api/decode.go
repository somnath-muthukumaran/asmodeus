package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"reflect"
	"regexp"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const bodyLimit = 10 << 20

var commandID = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

func invalid(message string) error {
	return &contracts.Refusal{Code: contracts.ErrorCodeInvalid, Message: message}
}

// decode reads a body and checks what the types alone do not.
func decode(w http.ResponseWriter, r *http.Request, into any) error {
	if media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || media != "application/json" {
		return invalid("Send the body as application/json.")
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, bodyLimit))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return invalid("The body is larger than 10 MB.")
	}
	if err != nil {
		return invalid("The body could not be read.")
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(into); err != nil {
		return invalid("The body is not valid: " + strings.TrimPrefix(err.Error(), "json: ") + ".")
	}
	if _, err := decoder.Token(); err != io.EOF {
		return invalid("The body holds more than one value.")
	}
	var given map[string]json.RawMessage
	if err := json.Unmarshal(body, &given); err != nil || given == nil {
		return invalid("The body has to be an object.")
	}

	value := reflect.ValueOf(into).Elem()
	for field, v := range value.Fields() {
		name, options, _ := strings.Cut(field.Tag.Get("json"), ",")
		required := !strings.Contains(options, "omitempty")
		if raw, ok := given[name]; required && (!ok || string(raw) == "null") {
			return invalid("“" + name + "” is missing.")
		}
		text := v
		if text.Kind() == reflect.Pointer && !text.IsNil() {
			text = text.Elem()
		}
		if text.Kind() == reflect.String && strings.TrimSpace(text.String()) == "" && (required || name == "title" || name == "name") {
			return invalid("“" + name + "” is empty.")
		}
		_, sent := given[name]
		if name == "commandId" && (required || sent) && !commandID.MatchString(text.String()) {
			return invalid("commandId has to be a UUID in small letters.")
		}
	}
	return checkEnums(value)
}

// checkEnums looks for values that are not in their list.
func checkEnums(v reflect.Value) error {
	if v.Kind() == reflect.String {
		if enum, ok := v.Interface().(interface{ Valid() bool }); ok && !enum.Valid() {
			return invalid("“" + v.String() + "” is not a known value of " + v.Type().Name() + ".")
		}
		return nil
	}
	var inside []reflect.Value
	switch v.Kind() {
	case reflect.Pointer:
		if !v.IsNil() {
			inside = append(inside, v.Elem())
		}
	case reflect.Slice:
		for i := range v.Len() {
			inside = append(inside, v.Index(i))
		}
	case reflect.Struct:
		for field, value := range v.Fields() {
			if field.IsExported() {
				inside = append(inside, value)
			}
		}
	}
	for _, value := range inside {
		if err := checkEnums(value); err != nil {
			return err
		}
	}
	return nil
}
