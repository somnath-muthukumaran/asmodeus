//go:build race

package api

// The race detector makes the database many times slower.
const sequences = 30
