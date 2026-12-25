package contracts

import (
	"fmt"
	"regexp"
)

// IDEA is the prefix of idea numbers, so no app may use it.
const reservedKey = "IDEA"

var appKey = regexp.MustCompile(`^[A-Z]{2,4}$`)

var partCodes = map[Part]string{
	PartBackend:  "BE",
	PartFrontend: "FE",
	PartTesting:  "QA",
}

// CheckAppKey returns nil if the key can be used for an app.
func CheckAppKey(key string) error {
	if !appKey.MatchString(key) {
		return fmt.Errorf("An app key is 2 to 4 capital letters, not “%s”.", key)
	}
	if key == reservedKey {
		return fmt.Errorf("The app key “%s” is reserved.", key)
	}
	return nil
}

func checkCount(n int) error {
	if n < 1 {
		return fmt.Errorf("Numbers start at 1, not %d.", n)
	}
	return nil
}

func keyed(key, form string, n int) (string, error) {
	if err := CheckAppKey(key); err != nil {
		return "", err
	}
	if err := checkCount(n); err != nil {
		return "", err
	}
	return fmt.Sprintf(form, key, n), nil
}

// NewIdeaNumber makes a number such as IDEA-7.
func NewIdeaNumber(n int) (IdeaNumber, error) {
	if err := checkCount(n); err != nil {
		return "", err
	}
	return fmt.Sprintf("%s-%d", reservedKey, n), nil
}

// NewTicketNumber makes a number such as PAY-131.
func NewTicketNumber(key string, n int) (TicketNumber, error) {
	return keyed(key, "%s-%d", n)
}

// NewReleaseNumber makes a number such as PAY-R4.
func NewReleaseNumber(key string, n int) (ReleaseNumber, error) {
	return keyed(key, "%s-R%d", n)
}

// NewTaskNumber makes a number such as PAY-131-BE.T3.
func NewTaskNumber(key string, ticket int, part Part, n int) (TaskNumber, error) {
	number, err := NewTicketNumber(key, ticket)
	if err != nil {
		return "", err
	}
	code, ok := partCodes[part]
	if !ok {
		return "", fmt.Errorf("Unknown part “%s”.", part)
	}
	if err := checkCount(n); err != nil {
		return "", err
	}
	return fmt.Sprintf("%s-%s.T%d", number, code, n), nil
}

// NewCheckNumber makes a number such as AC3.
func NewCheckNumber(n int) (CheckNumber, error) {
	if err := checkCount(n); err != nil {
		return "", err
	}
	return fmt.Sprintf("AC%d", n), nil
}
