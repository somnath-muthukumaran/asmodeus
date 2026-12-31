package agents

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// batchSkill takes the place of the building skill for one group of a batch.
const batchSkill = "bulk-migration-runner"

// baseline are the skills that a stage always has.
func (c Catalog) baseline(job Job) []string {
	if job.Group && job.Stage == contracts.StageKeyBuild {
		return []string{batchSkill}
	}
	var keys []string
	for _, s := range c.defaults.Agents.Skills {
		if slices.Contains(s.AlwaysForStage, job.Stage) {
			keys = append(keys, s.Key)
		}
	}
	return keys
}

// AlwaysHave are the agents that a built-in skill comes to by itself.
func (c Catalog) AlwaysHave(key string) []contracts.AgentKey {
	if key == batchSkill {
		return []contracts.AgentKey{stageAgent[contracts.StageKeyBuild]}
	}
	var all []contracts.AgentKey
	for _, s := range c.defaults.Agents.Skills {
		if s.Key != key {
			continue
		}
		for _, stage := range s.AlwaysForStage {
			if agent := stageAgent[stage]; !slices.Contains(all, agent) {
				all = append(all, agent)
			}
		}
	}
	return all
}

// SkillText is the text of a skill that is built in.
func (c Catalog) SkillText(key string) string { return baselineTexts[key] }

// baselineTexts are the texts of the skills that are built in.
var baselineTexts = map[string]string{
	"discovery-interview": `# What it is for
A new idea becomes clear in a few short questions.

# Always
- Ask everything in one round. Each question is about one thing, short, and in plain words.
- Offer two or three answers to choose from.
- Stop when the problem, the people and the limits are clear.

# Never
- Use technical words.
- Ask what the person already said.

# Show at the end
- A one-page brief.
- The questions that are still open.`,
	"prd-section-writer": `# What it is for
Each part can be read and signed on its own.

# Always
- Write one part at a time, in the order of the brief.
- Give every rule a check that can be tested.
- Mark what a person has to sign.

# Never
- Hide an open question inside a sentence.
- Write about how to build it.

# Show at the end
- The part, its checks, and the open questions.`,
	"registry-lookup": `# What it is for
Everybody uses the same names for the same things.

# Always
- Look in the screen map before you write.
- Use the exact name you find there.
- Say it when something is missing in the map.

# Never
- Invent a second name for a screen that exists.

# Show at the end
- The names you used, with a link to the map.`,
	"state-matrix": `# What it is for
No screen surprises people when it is empty, slow or broken.

# Always
- Draw default, empty, loading and error.
- Write the real words of every message.
- Say what the person can do next.

# Never
- Leave a state for later.

# Show at the end
- All states of the screen, side by side.`,
	"ticket-slicer": `# What it is for
Each ticket is useful on its own and can be tested.

# Always
- Give every check to exactly one ticket.
- Say which tickets can start now and which wait for screens.
- Keep a ticket under about 1,500 changed lines. Split a bigger one.

# Never
- Split by layer, such as one ticket for the database.

# Show at the end
- The tickets, their checks, and what waits for what.`,
	"task-graph-planner": `# What it is for
Many tasks can run at the same time without disturbing each other.

# Always
- Fix the agreements between parts first.
- Name the files each task may change.
- Say how many tasks can run at once.

# Never
- Let two tasks change the same file at the same time.

# Show at the end
- The tasks, their order, and the estimated cost.`,
	"test-plan-from-checks": `# What it is for
Every check has a proof.

# Always
- Write one test for each check.
- Name the evidence it leaves.
- Add the case where it goes wrong.

# Never
- Test only what is easy to test.

# Show at the end
- The checks, their tests and the evidence.`,
	"contract-first-api": `# What it is for
Two parts that are built at the same time fit together.

# Always
- Read the agreement before you write code.
- Test your side against its examples.
- Ask for a new version when something is missing.

# Never
- Change a fixed agreement inside a task.
- Return a field that the agreement does not have.

# Show at the end
- The tests against the agreement, all passed.`,
	"security-review": `# What it is for
No secret and no private data leaves the app.

# Always
- Look for keys and passwords in the change.
- Check who may call each new address.
- Ask of every access: can one person or client reach or change what belongs to another? Look also in guides and examples.
- Check what is written to the logs.

# Never
- Pass a change you did not read in full.

# Show at the end
- What you checked, and what you found.`,
	"review-against-checks": `# What it is for
The change does what the ticket asks, and nothing else.

# Always
- Connect each changed file to a check.
- Point at the line when something is wrong.
- Say which checks have no code yet.

# Never
- Ask for changes that are only a matter of taste.

# Show at the end
- The checks, with the files that belong to them.`,
	"write-migration": `# What it is for
Every change of the database can be undone, and no customer notices it.

# Always
- Do a dry run on a copy of the data first, and keep its result with the task.
- Write the way back next to the change.
- Fill new columns in small steps.
- Say how long a table is locked. When it could be more than two seconds, ask first.

# Never
- Drop or rename a column in the same release that stops using it.
- Run on the live database. The release does that.

# Show at the end
- The result of the dry run.
- The time it took, and the time to go back.`,
	"screen-to-components": `# What it is for
The built screen is the signed screen.

# Always
- Use the components of the design system first.
- Build every state that was drawn.
- Take colours and spacing from the system.

# Never
- Add a state that nobody signed.
- Copy a component to change one detail.

# Show at the end
- The states you built, each with the drawn one it belongs to.`,
	"visual-diff-check": `# What it is for
Differences are found before a person looks.

# Always
- Compare every state with the signed screen.
- List each difference with its place.
- Say which ones are on purpose.

# Never
- Accept a difference because it looks better.

# Show at the end
- The list of differences, or “none”.`,
	"flaky-or-bug": `# What it is for
A real bug goes back, and an unstable test does not stop the work.

# Always
- Run the test again three times.
- Compare what happened in each run.
- Say what you think, and how sure you are.

# Never
- Send work back after one failed run.
- Switch a test off.

# Show at the end
- The three runs, and your answer.`,
	"merge-mechanical": `# What it is for
Easy conflicts are solved, and hard ones go to a person.

# Always
- Solve imports, formatting and lock files.
- Run all tests after it.
- Stop when the meaning of the code is touched.

# Never
- Choose between two rules of the business.

# Show at the end
- What you solved, and what you left.`,
	batchSkill: `# What it is for
A hundred small changes are all done the same way.

# Always
- Change only the files of your group.
- Follow the example exactly.
- Report in the same four lines.

# Never
- Fix something else on the way.

# Show at the end
- File, done or not, reason, time.`,
}
