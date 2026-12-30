package agents

import "github.com/somnath-muthukumaran/asmodeus/packages/contracts"

// languageSkill is the short text for who writes, tests or reviews code of a
// language. What the repository says in its AGENTS.md is more exact.
type languageSkill struct{ key, name, body string }

const asTheFiles = "\n\n# Never\n- Bring in a new style, tool or package when the repository has one for it."

var languageSkills = map[string]languageSkill{
	"TypeScript": {"language-typescript", "TypeScript", `# Always
- Keep the types exact: no any, no cast that hides an error, no ts-ignore.
- Handle null and undefined where they can happen.
- Wait for every promise, and handle its failure.
- Check the types as well as the tests.` + asTheFiles},
	"JavaScript": {"language-javascript", "JavaScript", `# Always
- Keep the kind of modules that the package uses, import or require.
- Compare with === and check for missing values.
- Wait for every promise, and handle its failure.` + asTheFiles},
	"Go": {"language-go", "Go", `# Always
- Format with gofmt, and keep go vet clean.
- Handle every error, and wrap it with what was tried.
- Pass the context on. Close what you open. Leave no goroutine behind.
- Write table tests beside the code. For a handler use httptest.NewRecorder: a test may not open a port of its own.` + asTheFiles},
	"Python": {"language-python", "Python", `# Always
- Use the tools of the project: its test runner, its formatter, its type hints.
- Close files and connections with a with block.
- Catch only the exceptions you can handle. No list or dict as a default value.
- Use Decimal or whole cents for money.` + asTheFiles},
	"Java": {"language-java", "Java", `# Always
- Build and test with the wrapper of the project, Maven or Gradle.
- Close what you open with try-with-resources. Never swallow an exception.
- Keep fields final where you can. Use BigDecimal or whole cents for money.
- Follow the layers of the project, such as controller, service and repository.` + asTheFiles},
	"Kotlin": {"language-kotlin", "Kotlin", `# Always
- Use the types for missing values. No !! in new code.
- Prefer val and data classes.
- Keep coroutines in the scope they belong to.` + asTheFiles},
	"Rust": {"language-rust", "Rust", `# Always
- Format with cargo fmt, and keep clippy clean.
- Return a Result. No unwrap outside tests.
- No unsafe code without a reason beside it.` + asTheFiles},
	"Ruby": {"language-ruby", "Ruby", `# Always
- Run commands through bundle exec.
- Follow the test framework that is there, RSpec or Minitest.
- Rescue only the errors you can handle.` + asTheFiles},
	"PHP": {"language-php", "PHP", `# Always
- Declare types for parameters and results.
- Use prepared statements, and escape what goes into a page.
- Follow PSR-12 and the framework that is there.` + asTheFiles},
	"C#": {"language-csharp", "C#", `# Always
- Wait with await, and pass the cancellation token on. No .Result.
- Dispose with using. Keep the warnings about null clean.
- Follow the dependency injection of the project.` + asTheFiles},
}

// ofLanguages are the texts for the repository that a job works in.
func ofLanguages(job Job) []languageSkill {
	switch job.Stage {
	case contracts.StageKeyTests, contracts.StageKeyBuild, contracts.StageKeyReview:
	default:
		return nil
	}
	var all []languageSkill
	for _, name := range job.Languages {
		if one, known := languageSkills[name]; known {
			all = append(all, one)
		}
	}
	return all
}
