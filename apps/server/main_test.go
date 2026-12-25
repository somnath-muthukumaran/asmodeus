package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHandler(t *testing.T) {
	tests := []struct {
		path   string
		status int
		body   string
	}{
		{"/", http.StatusOK, "Asmodeus server is running."},
		{"/missing", http.StatusNotFound, "404 page not found\n"},
	}

	for _, test := range tests {
		recorder := httptest.NewRecorder()
		newHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, test.path, nil))

		if recorder.Code != test.status || recorder.Body.String() != test.body {
			t.Errorf("GET %s = %d %q, want %d %q", test.path, recorder.Code, recorder.Body.String(), test.status, test.body)
		}
	}
}
