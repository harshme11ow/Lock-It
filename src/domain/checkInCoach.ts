import { z } from 'zod'
import { instant, type Answers, type Preferences } from './model'

export const feedbackSchema = z.object({
  assessment: z.enum(['sufficient', 'clarify']),
  dimensions: z.object({ specificity: z.boolean(), relevance: z.boolean(), concreteOutcome: z.boolean(), actionableNextStep: z.boolean() }),
  missingInformation: z.array(z.string().max(300)).max(8),
  feedback: z.string().max(1000), followUpQuestion: z.string().max(500).nullable(),
  suggestedNextAction: z.string().max(300), needsClarification: z.boolean(),
})
export type Feedback = z.infer<typeof feedbackSchema>
export type Coach = Pick<Preferences, 'tone' | 'intensity'>

export const responseQuestions = {
  Completed: ['What specifically did you accomplish?', 'How did it go? What outcome did you achieve?', 'What are you doing next?'],
  Partial: ['What portion did you complete?', 'What remains?', 'What is your next concrete action?'],
  'In progress': ['What are you working on now?', 'What remains or needs attention?', 'What is your next concrete action?'],
  Missed: ['What prevented you from completing it?', 'What did you accomplish instead, if anything?', 'What is your specific recovery action?'],
  Rescheduled: ['Why did the plan change?', 'What still needs to happen?', 'What is your next concrete action?'],
} satisfies Record<Answers['outcome'], string[]>

const toneFeedback: Record<Coach['tone'], string> = {
  Encouraging: 'You have a next step. Give yourself time to follow through.',
  'Gentle Coach': 'Take a moment to reset, then start with the action you identified.',
  Professional: 'Your progress and next action are recorded.',
  Direct: 'Follow through on the next action you recorded.',
  'Tough Love': 'You picked a concrete next action. Make time for it today.',
  Blunt: 'The next action is clear. Put it into practice.',
  Analytical: 'Review the outcome and the next action at your next check-in.',
}
const filler = /^(?:yes|no|yep|yeah|ok|okay|done|completed|nothing|n\/a|stuff|maybe|idk|later|fine|good|i did it|worked on it|i studied|not sure|try harder|do it|do better|i will|same as before|some progress|made progress|did some work|got busy|too busy|had no time|ran out of time|things came up|something came up|it went well|all good|almost done|working on it|i got distracted|busy today)$/i
const tokens = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? []
const normalize = (text: string) => text.trim().toLowerCase().replace(/[.!?]+$/, '').trim()
function specific(text: string) {
  const detail = normalize(text).replace(/^(?:yes|yeah|yep|okay)[,.!\s]+/, '')
  return !filler.test(detail) && new Set(tokens(detail)).size >= 2 && /\p{L}/u.test(detail)
}
const genericAction = /^(?:try(?: again| harder)?|do (?:better|more)|work (?:harder|on (?:it|this|the task))|(?:finish|start|continue|complete|do|get back to) (?:it|this|that|the task)|keep going|be more productive|get it done|take it from there)$/i
const timingOnly = /^(?:(?:at|in|by|after)\s+.+|(?:today|tomorrow|tonight)(?:\s+(?:(?:at|by|after)\s+.+|morning|afternoon|evening))?)$/i
const obstacleStatement = /^(?:(?:because|due to)\b|(?:i|we)\s+(?:can't|cannot|couldn't|was|were)\b|(?:the|my|our)\s+.+?\s+(?:was|were|is|are|failed|broke|crashed|denied|blocked)\b)/i

function actionable(text: string) {
  const action = normalize(text)
    .replace(/^i(?:'ll| will| am going to)\s+/i, '')
    .replace(/^try to\s+/i, '')
    .replace(/\s+(?:later|soon|today|tomorrow|tonight|(?:at|by)\s+\d[\d: ]*(?:am|pm)?)$/i, '')
  return specific(action) && !genericAction.test(action) && !obstacleStatement.test(action) && !timingOnly.test(normalize(text))
}

const clarificationByTone: Record<Coach['tone'], string> = {
  Encouraging: 'One concrete detail will make your progress easier to see.',
  'Gentle Coach': 'Take your time and start with one detail you remember.',
  Professional: 'Add the missing detail to complete this update.',
  Direct: 'Answer the next question with a concrete detail.',
  'Tough Love': 'Pick one detail you can stand behind and name it.',
  Blunt: 'Give one concrete detail.',
  Analytical: 'Separate the recorded facts from what still needs clarification.',
}

const nextPlanByIntensity = [
  'Start when you’re ready at the time you chose.',
  'If it helps, set a reminder for your next step.',
  'Use the start time you recorded.',
  'Check your calendar for the time you selected.',
  'Check the time you selected and choose a backup window if it slips.',
]

export function recoveryGuidance(obstacle: string) {
  if (/\b(?:access denied|denied access|permission|locked out)\b/i.test(obstacle)) {
    return 'If access is still blocked, identify who can grant it and prepare the part you can work on offline.'
  }
  if (/\b(?:overtime|ran (?:late|long)|overran|time conflict|overlap)\b/i.test(obstacle)) {
    return 'If the time conflict persists, pick one piece you can finish in a short free block and decide what can wait.'
  }
  if (/\b(?:waiting (?:for|on)|dependent on|arrives)\b/i.test(obstacle)) {
    return 'While you wait for the dependency, prepare what you need for the first step after it arrives.'
  }
  return 'If the obstacle persists, choose a smaller step you can do independently.'
}

export function evaluateRules(answers: Answers, coach: Coach): Feedback {
  const questions = responseQuestions[answers.outcome]
  const timeframeNeeded = answers.outcome !== 'Completed'
  const dimensions = {
    specificity: specific(answers.detail), relevance: specific(answers.detail),
    concreteOutcome: (specific(answers.result) && normalize(answers.result) !== normalize(answers.detail))
      || (answers.outcome === 'Missed' && /^(nothing|none|n\/a)[.!\s]*$/i.test(answers.result.trim())),
    actionableNextStep: actionable(answers.next),
  }
  const missing = [
    ...(!dimensions.specificity ? [questions[0]] : []),
    ...(!dimensions.concreteOutcome ? [questions[1]] : []),
    ...(!dimensions.actionableNextStep ? [questions[2]] : []),
    ...(timeframeNeeded && !Number.isFinite(instant(answers.when)) ? ['When will you start that action?'] : []),
  ]
  return {
    assessment: missing.length ? 'clarify' : 'sufficient', dimensions, missingInformation: missing,
    feedback: missing.length ? clarificationByTone[coach.tone]
      : [toneFeedback[coach.tone], timeframeNeeded ? nextPlanByIntensity[coach.intensity - 1] : ''].filter(Boolean).join(' '),
    followUpQuestion: missing[0] ?? null, suggestedNextAction: answers.next.slice(0, 300), needsClarification: missing.length > 0,
  }
}
