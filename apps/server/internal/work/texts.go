package work

import "github.com/somnath-muthukumaran/asmodeus/packages/contracts"

// cardText is what a card says.
type cardText struct{ question, reason, afterYes, afterNo string }

var gateTexts = map[contracts.DecisionKind]cardText{
	contracts.DecisionKindWhat: {
		"Is this what should be built?", "The brief and the requirements are written.",
		"The work goes on with the screens and the tickets.", "The documents are written again.",
	},
	contracts.DecisionKindLook: {
		"Should it look like this?", "The screens are drawn.",
		"The tickets with screens can start.", "The screens are drawn again.",
	},
	contracts.DecisionKindPlanPrice: {
		"Is the plan and the price right?", "The work is split into tickets.",
		"The tickets start when what they need is there.", "The work is split again.",
	},
	contracts.DecisionKindAccept: {
		"Does it do what you wanted?", "Open it and try it.",
		"The ticket goes to merge.", "The ticket goes back to be built.",
	},
}

var (
	takeBackText = cardText{
		"Should this ticket be taken back?", "The opposite change is made and tested.",
		"The ticket is out of main and can be changed.", "The ticket stays in main.",
	}
	redoText = cardText{
		"The requirements changed. Should this ticket be done again?", "",
		"It is built again with the new text. What still fits stays.", "It goes on as it is.",
	}
	questionText = cardText{afterYes: "The agent goes on with your answer.", afterNo: "The work stays as it is."}
	accessText   = cardText{afterYes: "The agent may do exactly this, for this work only.", afterNo: "The agent goes on without it."}
	fileText     = cardText{afterYes: "You make this change yourself. The agent goes on without the file.", afterNo: "The file stays as it is."}
	blockedText  = cardText{
		question: "The agent cannot go on. What now?",
		afterYes: "What you choose happens.", afterNo: "The work stays as it is.",
	}
	crashText = cardText{
		"The agent broke off four times. What now?", "It did not finish any of the four times.",
		"What you choose happens.", "The work stays as it is.",
	}
	triesText = cardText{
		"The agent used up its tries. What now?", "It was sent back three times.",
		"What you choose happens.", "The work stays as it is.",
	}
	sameText = cardText{
		"The same error came three times. What now?", "Starting anew did not help.",
		"What you choose happens.", "The work stays as it is.",
	}
	unchangedText = cardText{
		"Nothing was changed. What now?", "You asked for a change, and the agent handed in the same code twice.",
		"What you choose happens.", "The work stays as it is.",
	}
	disagreeText = cardText{
		"Two agents disagree. Should this be repaired?", "The builder and a second reviewer do not see what the review found.",
		"What you choose happens.", "The work stays as it is.",
	}
	conflictText = cardText{
		"This ticket and main changed the same place. How should it be settled?", "Another change went into main first, and the two do not fit by themselves.",
		"The result is reviewed again, and you try it again before it goes to main.", "The ticket waits, and main stays as it is.",
	}
	mergeText = cardText{
		"The merge did not work in every repository. What now?", "What was merged stays in main.",
		"What you choose happens.", "The work stays as it is.",
	}
	ruleText = cardText{
		"The same change failed in several groups for the same reason. What now?", "The rule for the change does not fit all places.",
		"The trial is made again with what the groups ran into. The open groups follow it.", "The work stays as it is.",
	}
	groupsText = cardText{
		"Some groups of this change did not work. What now?", "Each of them was tried twice.",
		"What you choose happens. What is done stays done.", "The work stays as it is.",
	}
	newWorkText = cardText{
		"Should an agent start on “{title}”?", "Somebody who may not start work wrote this down.",
		"An agent starts at once.", "It stays in Tickets, and nothing starts.",
	}
	newIdeaText = cardText{
		"Should work on “{title}” start?", "Somebody who may not start work asked for it.",
		"The work starts with a plan and a price.", "It is declined, and nothing starts.",
	}
	noTicketsText = cardText{
		"Every ticket of this idea is cancelled. What now?", "Nothing is left to build.",
		"What you choose happens.", "The idea stays as it is.",
	}
	biggerText = cardText{
		"This is bigger than a quick fix. Should it become an idea?", "The work touches more than expected.",
		"The note becomes an idea and this ticket is cancelled.", "It goes on as a quick fix.",
	}
)

const (
	optionTryAgain   = "try_again"
	optionSimpler    = "simpler"
	optionSkip       = "skip"
	optionHelp       = "help"
	optionSplitAgain = "split_again"
	optionCancelIdea = "cancel_idea"
	optionTakeBack   = "take_back"
	optionRepair     = "repair"
	optionLeave      = "leave"
)

var (
	stuckOptions = []contracts.DecisionOption{
		{Key: optionTryAgain, Text: "Try again"}, {Key: optionSimpler, Text: "Make it simpler"},
		{Key: optionSkip, Text: "Skip it"}, {Key: optionHelp, Text: "Get help"},
	}
	disagreeOptions  = []contracts.DecisionOption{{Key: optionRepair, Text: "Repair it"}, {Key: optionLeave, Text: "Leave it as it is"}}
	mergeOptions     = []contracts.DecisionOption{{Key: optionTryAgain, Text: "Try again"}, {Key: optionTakeBack, Text: "Take it back"}}
	noTicketsOptions = []contracts.DecisionOption{{Key: optionSplitAgain, Text: "Split again"}, {Key: optionCancelIdea, Text: "Cancel the idea"}}
)

// Reasons of a stage run that ended without a result that counts. The ones that
// start with rework count as a try of the agent.
const (
	rework        = "Rework: "
	trialWas      = "Trial: "
	sentBack      = "Sent back: "
	tryAgain      = "Try again"
	takenBack     = "Taken back"
	takingBack    = "Taking back"
	changedSince  = "A document it was built on has changed."
	riskFound     = "A risk was found, so more has to be checked."
	copyReader    = "Second reader"
	copyTakeBack  = "Take back"
	copyContested = "One point: "
	reviewCheck   = "Review"
	codeChanged   = "The code has changed since it was reviewed."
	splitAnswers  = "Answers"
	cutInTwo      = "These are more than 12 tickets. The idea could be cut in two."
	leftOutOfWork = "This step was left out on purpose."
)

// questions are what each of three reviewers asks.
var questions = []string{"Does it do what was asked?", "Is it safe?", "Is it well built?"}
