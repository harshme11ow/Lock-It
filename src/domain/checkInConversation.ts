import { addDays, atLocal, formatDay, formatTime, localDay } from './calendar'
import { saveResponse } from './checkins'
import { evaluateRules, responseQuestions } from './checkInCoach'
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
  ask(chat, 'finished', feedback.assessment === 'sufficient' ? feedback.feedback : 'I recorded your update and explanation.')
}

function afterReflection(data: Workspace, check: Check, chat: CheckInChatState, field: Reflection, now: number) {
  const nextField = reflectionFields[reflectionFields.indexOf(field) + 1]
  if (nextField) {
    ask(chat, nextField, question(nextField, chat.answers.outcome))
  } else if (chat.answers.outcome !== 'Completed') {
    ask(chat, 'when', timeQuestion)
  } else if (data.tasks.some((entry) => entry.id === check.taskId && !entry.deletedAt && entry.status !== 'Completed')) {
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
      const outcome = readOutcome(reply)
      if (!outcome) {
        ask(chat, 'outcome', outcomeHints)
        break
      }
      chat.answers = { ...blankAnswers(), outcome }
      const detail = /^(?:completed|finished|done|partial|missed|rescheduled|in progress)[.:,]\s+(.+)$/is.exec(reply)?.[1]
      if (detail) chat.answers.detail = detail
      if (detail && evaluateRules(chat.answers, preferences).dimensions.specificity) {
        afterReflection(data, check, chat, 'detail', now)
      } else {
        chat.answers.detail = ''
        ask(chat, 'detail', question('detail', outcome))
      }
      break
    }
    case 'detail':
    case 'result':
    case 'next': {
      const field = chat.prompt
      chat.answers[field] = reply
      const dimensions = evaluateRules(chat.answers, preferences).dimensions
      const valid = field === 'detail' ? dimensions.specificity
        : field === 'result' ? dimensions.concreteOutcome : dimensions.actionableNextStep
      if (valid) afterReflection(data, check, chat, field, now)
      else clarify(check, chat, field, 'Could you clarify? ' + question(field, chat.answers.outcome), now)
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
