import { addDays, atLocal, formatDay, formatTime, localDay } from './calendar'
import { saveResponse } from './checkins'
import { evaluateRules, recoveryGuidance, responseQuestions } from './checkInCoach'
import { coachContext } from './coachContext'
import { dayKey, instant, iso, outcomes, type Answers, type Check, type CheckInChatState, type Preferences, type Workspace } from './model'

type Prompt = CheckInChatState['prompt']
type Reflection = 'detail' | 'result' | 'next'
const reflectionFields: Reflection[] = ['detail', 'result', 'next']
const opening = 'How did the commitment go?'
const blankAnswers = (): Answers => ({ outcome: 'Completed', detail: '', result: '', next: '', when: '' })
const outcomeHints = 'Did you finish, make partial progress, stay in progress, miss it, or reschedule?'
const timeQuestion = 'When will you start that action?'
const timeHint = 'Try “in 30 minutes”, “tomorrow at 9 am”, or a date and time in YYYY-MM-DD HH:mm format.'

function append(chat: CheckInChatState, speaker: 'coach' | 'user', text: string) {
  const id = (chat.messages.at(-1)?.id ?? 0) + 1
  chat.messages = [...chat.messages.slice(-79), { id, speaker, text }]
}

function ask(chat: CheckInChatState, prompt: Prompt, text: string) {
  chat.prompt = prompt
  append(chat, 'coach', text)
}

function question(field: Reflection, outcome: Answers['outcome']) {
  if (field === 'result' && outcome === 'Completed') return 'What outcome did you achieve?'
  return responseQuestions[outcome][reflectionFields.indexOf(field)]
}

function contextualQuestion(data: Workspace, check: Check, chat: CheckInChatState, field: Reflection) {
  const { commitment, previousCheckIns, recoveries, completedRecoveries } = coachContext(data, check)
  const outcome = chat.answers.outcome
  const criteria = commitment?.criteria.trim().slice(0, 150)
  if (field === 'detail' && commitment?.title && !['Missed', 'Rescheduled'].includes(outcome)) {
    return previousCheckIns?.length
      ? 'What progress have you made on “' + commitment.title + '” since your last check-in?'
      : 'Which part of “' + commitment.title + '” did you work on?'
  }
  if (field === 'result' && criteria && ['Completed', 'Partial', 'In progress'].includes(outcome)) {
    return 'Your completion criterion is “' + criteria + '”. What met it, or what remains?'
  }
  if (field === 'next' && ['Missed', 'Partial', 'Rescheduled'].includes(outcome)) {
    const active = recoveries[0]
    if (active) return 'Given the existing recovery action “' + active.action + '”, what smaller step can you take without duplicating it?'
    if (completedRecoveries?.length) return 'What small step helped you recover last time that you could use again?'
    if (commitment?.deadline) return 'What small step can you finish before the deadline, or what can you do next if it has passed?'
    if (commitment && outcome === 'Partial') return 'Which remaining piece of “' + commitment.title + '” can you take on next?'
    if (commitment) return 'What is the smallest action you can take on “' + commitment.title + '” given the obstacle you reported?'
  }
  return question(field, outcome)
}

// A labeled result is distinct from the progress or obstacle already reported.
function captureDetail(chat: CheckInChatState, text: string) {
  const result = /^(.+?)[;\n]\s*(?:result|remaining)\s*:\s*(.+)$/is.exec(text)
  chat.answers.detail = result?.[1].trim() ?? text
  if (result) chat.answers.result = result[2].trim()
}

function clarificationQuestion(data: Workspace, check: Check, chat: CheckInChatState, field: Reflection) {
  const initial = 'Could you clarify? ' + contextualQuestion(data, check, chat, field)
  // The current prompt precedes the reply just appended to the transcript.
  if (chat.messages.at(-2)?.text !== initial) return initial
  if (field === 'next') return 'Name one thing you could do and what you would work on, such as “draft the first paragraph”.'
  if (field === 'detail' && ['Missed', 'Rescheduled'].includes(chat.answers.outcome)) {
    return 'What happened that changed your plan, and how did it affect the work?'
  }
  return 'Give one observable detail, such as a step you completed, something still missing, or a result you verified.'
}

export function checkInChat(check: Check, preferences: Preferences): CheckInChatState {
  if (check.chat) return check.chat
  const chat: CheckInChatState = { answers: check.answers ?? blankAnswers(), prompt: 'outcome', correction: '', messages: [] }
  ask(chat, 'outcome', opening)
  if (!check.answers) return chat

  // Older check-ins saved structured answers without a transcript.
  append(chat, 'user', check.answers.outcome)
  for (const field of reflectionFields) {
    if (!check.answers[field]) continue
    append(chat, 'coach', question(field, check.answers.outcome))
    append(chat, 'user', check.answers[field])
  }
  if (check.answers.when) {
    append(chat, 'coach', timeQuestion)
    const day = localDay(instant(check.answers.when), preferences.zone)
    append(chat, 'user', formatDay(day) + ' at ' + formatTime(check.answers.when, preferences))
  }

  if (check.status === 'submitted') {
    ask(chat, 'finished', 'Check-in recorded.')
  } else {
    const unresolved = check.followUp || evaluateRules(check.answers, preferences).followUpQuestion
    const field = reflectionFields.find((item, index) => question(item, chat.answers.outcome) === unresolved
      || responseQuestions[chat.answers.outcome][index] === unresolved)
    ask(chat, field ?? (unresolved === timeQuestion ? 'when' : 'detail'),
      field ? question(field, chat.answers.outcome) : unresolved ?? question('detail', chat.answers.outcome))
  }
  return chat
}

function readOutcome(text: string): Answers['outcome'] | null {
  const value = text.toLowerCase().replaceAll('’', "'").trim()
  const exact = outcomes.find((outcome) => outcome.toLowerCase() === value)
  if (exact) return exact
  if (/\b(?:reschedul\w*|mov(?:e|ed|ing) it to|push(?:ed)? it back|postpon\w*)\b/.test(value)) return 'Rescheduled'
  if (/\b(?:partial(?:ly)?|half(?:way)?|some progress|only (?:finished|did)|part of)\b/.test(value)) return 'Partial'
  if (/\b(?:still working|working on|in progress|not finished|haven't finished|started|not done yet)\b/.test(value)) return 'In progress'
  if (/^(?:no|missed|not yet)[.!?]*$/.test(value) || /\b(?:did(?:n't| not) (?:finish|complete|do|start|get)|haven't (?:gotten|started|done)|never (?:got|started)|missed it|could(?:n't| not) (?:finish|complete))\b/.test(value)) return 'Missed'
  if (/^(?:yes|yeah|yep|done|finished|completed)[.!?]*$/.test(value) || /^(?:completed|finished|done)\b/.test(value)
      || /\b(?:i (?:finished|completed|solved|fixed|sent|submitted)\b|i did it\b|got it done\b)/.test(value)) return 'Completed'
  return null
}

export function parseCheckInTime(text: string, now: number, zone: string): string | null {
  const input = text.trim().toLowerCase().replace(/\b([ap])\.m\.?\b\.?/g, '$1m').replace(/[.!?]$/, '')
  if (['now', 'right now', 'immediately'].includes(input)) return iso(now)
  const relative = /^in\s+(\d{1,4})\s*(minutes?|mins?|m|hours?|hrs?|h)$/.exec(input)
  if (relative) {
    const amount = Number(relative[1])
    return amount > 0 ? iso(now + amount * (/^h/.test(relative[2]) ? 3_600_000 : 60_000)) : null
  }

  const parts = /^(?:(today|tomorrow|\d{4}-\d{2}-\d{2})(?:\s+(?:at\s+)?|t))?(?:at\s+)?(.+)$/.exec(input)
  if (!parts) return null
  const today = localDay(now, zone)
  const day = parts[1] === 'tomorrow' ? addDays(today, 1) : parts[1] && parts[1] !== 'today' ? parts[1] : today
  if (!dayKey.safeParse(day).success) return null
  const clock = parts[2] === 'noon' ? '12:00' : parts[2] === 'midnight' ? '00:00' : parts[2]
  const fields = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(clock)
  if (!fields || (!fields[2] && !fields[3])) return null
  let hours = Number(fields[1])
  const minutes = Number(fields[2] ?? 0)
  if (minutes >= 60 || hours >= 24 || (fields[3] && (hours < 1 || hours > 12))) return null
  if (fields[3]) hours = hours % 12 + (fields[3] === 'pm' ? 12 : 0)
  const at = atLocal(day, String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0'), zone)
  return at >= now ? iso(at) : null
}

function checkAndPrefs(data: Workspace, checkId: string) {
  const check = data.checks.find((entry) => entry.id === checkId)
  if (!check || check.status === 'dismissed' || !data.preferences) throw new Error('This check-in is no longer available.')
  return { check, preferences: data.preferences }
}

function clarify(check: Check, chat: CheckInChatState, prompt: Prompt, text: string, now: number) {
  ask(chat, prompt, text)
  if (check.status === 'submitted') return
  check.firstResponseAt ??= iso(now)
  check.clarificationAt ??= iso(now)
  check.status = 'clarify'
  check.followUp = text
}

function finish(data: Workspace, check: Check, chat: CheckInChatState, now: number, markTask = false) {
  const task = data.tasks.find((item) => item.id === check.taskId && !item.deletedAt)
  saveResponse(data, check.id, chat.answers, null, now, { markTask: markTask && Boolean(task), correction: chat.correction })
  delete chat.correctionStartedAt
  const feedback = evaluateRules(chat.answers, data.preferences!)
  const recovery = ['Missed', 'Partial', 'Rescheduled'].includes(chat.answers.outcome)
  const suggestion = recovery && feedback.assessment === 'sufficient' && !data.recovery.some((entry) => entry.checkId === check.id)
    ? ' ' + recoveryGuidance(chat.answers.detail) + ' Open Plan recovery to review your action and start time.'
    : ''
  ask(chat, 'finished', feedback.assessment === 'sufficient' ? feedback.feedback + suggestion : 'I recorded your update and explanation.')
}

function afterReflection(data: Workspace, check: Check, chat: CheckInChatState, field: Reflection, now: number) {
  const dimensions = evaluateRules(chat.answers, data.preferences!).dimensions
  const valid = { detail: dimensions.specificity, result: dimensions.concreteOutcome, next: dimensions.actionableNextStep }
  const nextField = reflectionFields.slice(reflectionFields.indexOf(field) + 1).find((candidate) => !valid[candidate])
  if (nextField) {
    ask(chat, nextField, contextualQuestion(data, check, chat, nextField))
  } else if (chat.answers.outcome !== 'Completed' && !chat.answers.when) {
    ask(chat, 'when', timeQuestion)
  } else if (chat.answers.outcome === 'Completed' && data.tasks.some((entry) => entry.id === check.taskId && !entry.deletedAt && entry.status !== 'Completed')) {
    ask(chat, 'task', 'Should I mark this task complete in My Tasks?')
  } else {
    finish(data, check, chat, now)
  }
}

export function beginChatCorrection(data: Workspace, checkId: string) {
  const { check, preferences } = checkAndPrefs(data, checkId)
  const chat = checkInChat(check, preferences)
  if (chat.prompt === 'finished') {
    ask(chat, 'correction', 'What would you like to correct about this check-in?')
    chat.correctionStartedAt = chat.messages.at(-1)!.id
  } else if (canExplainReply(check, chat)) {
    chat.resumeAfter = chat.prompt
    ask(chat, 'explanation', 'What should I know before accepting that answer?')
  }
  check.chat = chat
}

export function restartCheckInChat(data: Workspace, checkId: string) {
  const { check, preferences } = checkAndPrefs(data, checkId)
  const chat = checkInChat(check, preferences)
  if (check.status === 'submitted') {
    const messages = chat.messages.filter((entry) => entry.id < (chat.correctionStartedAt ?? 0))
    check.chat = messages.length && check.answers ? { prompt: 'finished', answers: check.answers, correction: check.overrideReason, messages }
      : checkInChat({ ...check, chat: undefined }, preferences)
    return
  }
  chat.answers = blankAnswers()
  chat.correction = ''
  delete chat.resumeAfter
  ask(chat, 'outcome', 'Let’s start again. ' + opening)
  check.chat = chat
}

export function canExplainReply(check: Check, chat: CheckInChatState): chat is CheckInChatState & { prompt: Reflection } {
  return check.status === 'clarify' && Boolean(check.followUp)
    && reflectionFields.some((field) => field === chat.prompt && Boolean(chat.answers[field])
      && chat.messages.at(-1)?.text === check.followUp)
}

export function replyToCheckIn(data: Workspace, checkId: string, text: string, now: number) {
  const { check, preferences } = checkAndPrefs(data, checkId)
  const chat = checkInChat(check, preferences)
  const reply = text.trim()
  if (!reply || reply.length > 4000 || chat.prompt === 'finished') return
  append(chat, 'user', reply)

  switch (chat.prompt) {
    case 'outcome': {
      const labeled = /^([^.:,\n]+)[.:,]\s+(.+)$/s.exec(reply)
      const labeledOutcome = labeled ? readOutcome(labeled[1]) : null
      const outcome = labeledOutcome ?? readOutcome(reply)
      if (!outcome) {
        ask(chat, 'outcome', outcomeHints)
        break
      }
      chat.answers = { ...blankAnswers(), outcome }
      const detail = labeledOutcome ? labeled?.[2] : undefined
      if (detail) captureDetail(chat, detail)
      if (detail && evaluateRules(chat.answers, preferences).dimensions.specificity) {
        afterReflection(data, check, chat, 'detail', now)
      } else {
        chat.answers.detail = ''
        ask(chat, 'detail', contextualQuestion(data, check, chat, 'detail'))
      }
      break
    }
    case 'detail':
    case 'result':
    case 'next': {
      const field = chat.prompt
      // Only reuse explicitly labeled information. Avoid inferring a commitment from a casual time reference.
      const start = field === 'next' && chat.answers.outcome !== 'Completed'
        ? /^(.+?)[;\n]\s*start\s*:\s*(.+)$/is.exec(reply) : null
      if (field === 'detail') captureDetail(chat, reply)
      else chat.answers[field] = start?.[1].trim() ?? reply
      if (start) chat.answers.when = parseCheckInTime(start[2], now, preferences.zone) ?? ''
      const dimensions = evaluateRules(chat.answers, preferences).dimensions
      const valid = field === 'detail' ? dimensions.specificity
        : field === 'result' ? dimensions.concreteOutcome : dimensions.actionableNextStep
      if (valid) afterReflection(data, check, chat, field, now)
      else clarify(check, chat, field, clarificationQuestion(data, check, chat, field), now)
      break
    }
    case 'when': {
      const when = parseCheckInTime(reply, now, preferences.zone)
      if (when) {
        chat.answers.when = when
        finish(data, check, chat, now)
      } else clarify(check, chat, 'when', 'What time will you start? ' + timeHint, now)
      break
    }
    case 'task':
      if (/^(?:yes(?:,? please)?|yeah|yep|sure|mark (?:the task|it) complete)[.!]*$/i.test(reply)) finish(data, check, chat, now, true)
      else if (/^(?:no(?:,? thanks)?|nope|not now|keep it open)[.!]*$/i.test(reply)) finish(data, check, chat, now)
      else ask(chat, 'task', 'Reply “yes” to mark the task complete, or “no” to keep its current status.')
      break
    case 'correction':
      chat.correction = reply
      chat.answers = blankAnswers()
      ask(chat, 'outcome', 'Let’s update your check-in. ' + opening)
      break
    case 'explanation': {
      const previous = chat.resumeAfter
      if (!previous) throw new Error('This reply no longer needs an explanation.')
      chat.correction = [chat.correction, reply].filter(Boolean).join('\n').slice(0, 4000)
      delete chat.resumeAfter
      afterReflection(data, check, chat, previous, now)
      break
    }
  }
  check.chat = chat
  return chat
}
