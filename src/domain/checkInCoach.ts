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
const filler = /^(?:yes|no|yep|yeah|ok|okay|done|completed|nothing|n\/a|stuff|maybe|idk|later|fine|good|i did it|worked on it|i studied|not sure|try harder|do it|do better|i will|same as before)[.!?\s]*$/i
const tokens = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? []
function specific(text: string) {
  const detail = text.trim().replace(/^(?:yes|yeah|yep|okay)[,.!\s]+/i, '')
  return !filler.test(detail) && tokens(detail).length >= 2
}
const actionable = (text: string) => specific(text) && !/^(try harder|do better|work harder|try again|finish it|keep going|work on it|do more)[.!?\s]*$/i.test(text.trim())

export function evaluateRules(answers: Answers, coach: Coach): Feedback {
  const questions = responseQuestions[answers.outcome]
  const timeframeNeeded = answers.outcome !== 'Completed'
  const dimensions = {
    specificity: specific(answers.detail), relevance: specific(answers.detail),
    concreteOutcome: specific(answers.result) || (answers.outcome === 'Missed' && /^(nothing|none|n\/a)[.!\s]*$/i.test(answers.result)),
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
    feedback: missing.length ? (coach.intensity < 3 ? 'Add one detail to make this update useful to you.' : 'One or more details need clarification.')
      : toneFeedback[coach.tone] + (coach.intensity >= 4 && answers.outcome !== 'Completed' ? ' Check your calendar for the time you selected.' : ''),
    followUpQuestion: missing[0] ?? null, suggestedNextAction: answers.next.slice(0, 300), needsClarification: missing.length > 0,
  }
}
