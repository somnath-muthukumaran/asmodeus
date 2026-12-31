package identity

import "github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"

// ForTests is New with a made-up GitHub and a made-up mail server.
func ForTests(service *work.Service, settings Settings, github string, send func(to, subject, text string) error) *Identity {
	i := New(service, &settings)
	i.github, i.githubAPI, i.send = github, github, send
	return i
}
