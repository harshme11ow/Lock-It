import { addDays, daysApart, localDay, weekday } from './calendar'
import { instant, iso, newId, stableId, type Workspace } from './model'
import { categories, levels, type Challenge, type Opportunity, type Reinforcement, type ReviewKind } from './reinforcementModel'

export const reviewQuestions: Record<ReviewKind, string[]> = {
  morning: ['What is one behavior you want to remember today?'],
  midday: ['How intentional has your day felt?', 'Which intention matters right now?', 'What is your next useful action?'],
  evening: ['What did you remember at the right moment?', 'What did you follow through on?', 'What did you forget?',
    'What got in the way?', 'What cue or environmental change would help tomorrow?', 'What matters most tomorrow?'],
  weekly: ['What pattern stood out?', 'What one adjustment do you want to try next week?'],
}

export const journey = [
  ['Establish directives', 'Choose three to five principles that matter to you.', 'directives'],
  ['Find the situations you forget', 'Name one moment when you go on autopilot.', 'intentions'],
  ['Place a physical cue', 'Put a reminder where the decision happens.', 'external'],
  ['Pick a digital cue', 'Set up one practical desktop or iPhone reminder.', 'external'],
  ['Write an if–then rule', 'Pair a specific situation with one small action.', 'intentions'],
  ['Prepare your morning', 'Pick a short time to review what matters.', 'schedule'],
  ['Try an evening reset', 'Leave one preparation step for tomorrow.', 'review'],
  ['Review the first week', 'Look at reported awareness and execution separately.', 'analytics'],
  ['Refine timing', 'Move one cue closer to when you can act.', 'schedule'],
  ['Reduce friction', 'Make your first action easier to begin.', 'intentions'],
  ['Observe your baseline', 'Try one manageable challenge or record your starting point.', 'training'],
  ['Review cues', 'Record which reminder helped and which got in the way.', 'review'],
  ['Simplify', 'Keep the cues that serve a clear purpose.', 'schedule'],
  ['Choose your next step', 'Keep a sustainable routine or start a training phase.', 'training'],
] as const

export function nextDayChecklist(answers: string[]) {
  return [
    answers[4]?.trim() ? 'Set up the cue — ' + answers[4].trim() : '',
    answers[5]?.trim() ? 'Review first — ' + answers[5].trim() : '',
    answers[3]?.trim() ? 'Plan for this obstacle — ' + answers[3].trim() : '',
  ].filter(Boolean)
}

export function adjustmentFor(reason: Opportunity['failure']) {
  switch (reason) {
    case 'Genuinely forgot':
    case 'Did not notice reminder': return 'Put one cue where the decision happens.'
    case 'Remembered too late':
    case 'Reminder arrived at the wrong time': return 'Move the cue to a moment when you can take the first step.'
    case 'Became accustomed to reminder': return 'Refresh the cue wording, placement, or frequency.'
    case 'Remembered but ignored the intention':
    case 'Chose immediate gratification': return 'Make the intentional choice easier to start and add a small pause before the alternative.'
    case 'Felt overwhelmed':
    case 'Task appeared too difficult':
    case 'Procrastinated':
    case 'Experienced excessive friction': return 'Try a smaller starting action you can do in two minutes.'
    case 'Exhaustion or insufficient recovery':
    case 'Illness': return 'Protect recovery time and reduce or pause the challenge.'
    case 'Unexpected interruption':
    case 'Schedule conflict': return 'Choose a more reliable time or an action that works around interruptions.'
    case 'Changed priorities':
    case 'Intention no longer applicable': return 'Review whether to revise or archive this intention.'
    default: return ''
  }
}

const examples: readonly [number, number, string, number, string][] = [
  [2, 0, 'Begin the morning without recreational phone use', 10, 'Stand up before picking up the phone.'],
  [4, 0, 'Make the bed after getting up', 3, 'Straighten the blanket.'],
  [2, 0, 'Eat a meal without entertainment', 10, 'Spend the first two minutes without a screen.'],
  [0, 0, 'Take an easy walk without headphones', 10, 'Walk for two minutes on a comfortable route.'],
  [4, 0, 'Complete a small avoided chore', 5, 'Put away one item.'],
  [2, 0, 'Wait briefly without reaching for the phone', 3, 'Wait for thirty seconds.'],
  [0, 0, 'Take the stairs when practical', 2, 'Choose one comfortable flight if accessible.'],
  [4, 0, 'Begin a necessary task', 2, 'Open the materials and choose the first step.'],
  [1, 1, 'Complete one focused work block', 45, 'Work for five minutes with a break available.'],
  [1, 1, 'Read challenging material', 15, 'Read one paragraph and write a question.'],
  [1, 1, 'Attempt a problem before asking AI', 15, 'Write down what you know and one next step.'],
  [2, 1, 'Delay an optional impulse', 10, 'Pause for one minute before deciding.'],
  [0, 1, 'Begin your usual comfortable exercise', 15, 'Try two minutes at an easy pace.'],
  [3, 1, 'Initiate a low-stakes conversation', 10, 'Offer a greeting or ask one question.'],
  [2, 1, 'Take a break from recreational screens', 20, 'Spend five minutes screen-free.'],
  [4, 1, 'Begin meaningful work before entertainment', 20, 'Complete five minutes of the priority first.'],
  [1, 2, 'Complete focused blocks with breaks', 75, 'Finish one comfortable work block.'],
  [3, 2, 'Attend a networking event independently', 45, 'Attend briefly and greet one person.'],
  [3, 2, 'Ask for constructive feedback', 20, 'Ask one person a specific question.'],
  [2, 2, 'Plan an afternoon with less social media', 120, 'Choose one short offline block.'],
  [3, 2, 'Have a necessary, respectful conversation', 30, 'Write down the point you need to raise.'],
  [4, 2, 'Volunteer for a manageable responsibility', 30, 'Ask about one small way to help.'],
  [1, 2, 'Return to a long-term project', 45, 'Do five minutes of useful work or document the next step.'],
]

export function blankChallenge(): Challenge {
  return { id: newId(), title: '', category: categories[0], level: levels[0], description: '', benefit: '',
    minutes: 5, minimum: '', criteria: '', frequency: 1, conditions: '', safety: '',
    directiveId: null, intentionId: null, archived: false }
}

export function loadChallengeLibrary(data: Reinforcement) {
  for (const [category, level, title, minutes, minimum] of examples) {
    const id = stableId('reinforcement-challenge', title)
    if (data.challenges.some((item) => item.id === id)) continue
    data.challenges.push({ ...blankChallenge(), id, title, description: title + ' at a comfortable pace.',
      category: categories[category], level: levels[level], minutes, minimum,
      benefit: 'Practice starting and following through at a manageable level.',
      criteria: 'Finish the planned action or record the minimum version.',
      safety: 'Adapt to your circumstances. Stop or choose a smaller version if the effort becomes excessive.' })
  }
}

export function assignChallenge(data: Reinforcement, id: string, day: string, now: number) {
  const challenge = data.challenges.find((item) => item.id === id)
  if (!challenge || challenge.archived || !data.training.categories.includes(challenge.category) || data.training.paused ||
      data.training.recoveryUntil && day <= data.training.recoveryUntil) return false
  const key = stableId('challenge-assignment', id + ':' + day)
  const weekStart = addDays(day, -6)
  if (data.attempts.some((item) => item.id === key) || data.attempts.filter((item) =>
    item.challengeId === id && item.day >= weekStart && item.day <= day && item.result !== 'rest').length >= challenge.frequency) return false
  data.attempts.push({ id: key, challengeId: id, day, assignedAt: iso(now), reportedAt: null,
    result: 'pending', anticipated: null, experienced: null, exhaustion: null, minutes: null, notes: '' })
  return true
}

export function progression(data: Reinforcement, today: string) {
  const options = data.training
  const since = options.phaseStart
  const reports = data.attempts.filter((item) => since && item.day >= since && item.day <= today &&
    item.result !== 'pending' && item.result !== 'rest').sort((a, b) => a.day.localeCompare(b.day))
  const rate = fraction(reports.filter((item) => ['completed', 'minimum'].includes(item.result)).length, reports.length)
  const effort = reports.flatMap((item) => item.experienced == null ? [] : [item.experienced])
  const exhaustion = reports.flatMap((item) => item.exhaustion == null ? [] : [item.exhaustion])
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const split = Math.floor(exhaustion.length / 2)
  const rising = split > 0 && mean(exhaustion.slice(split)) - mean(exhaustion.slice(0, split)) >= 2
  const manageable = effort.length >= 2 && mean(effort) <= options.challengeLimit &&
    exhaustion.length >= 2 && exhaustion.slice(-3).every((value) => value <= options.challengeLimit) && !rising
  return { rate, reports: reports.length, manageable, rising,
    ready: Boolean(since && daysApart(since, today) + 1 >= options.minimumDays && reports.length >= 3 &&
      rate.value != null && rate.value >= options.adherence && manageable && !options.paused && !options.maintain &&
      !(options.recoveryUntil && today <= options.recoveryUntil) && options.phase < 5) }
}

function sustainableWeeks(attempts: Reinforcement['attempts'], through: string, training: Reinforcement['training']) {
  const weeks = new Map<string, Reinforcement['attempts']>()
  for (const attempt of attempts) {
    if (attempt.result === 'pending' || attempt.result === 'rest') continue
    const start = addDays(attempt.day, -weekday(attempt.day))
    const rows = weeks.get(start) ?? []
    rows.push(attempt)
    weeks.set(start, rows)
  }
  let start = addDays(through, -weekday(through) - 7)
  let streak = 0
  while (weeks.has(start)) {
    const rows = weeks.get(start)!
    const successful = rows.filter((item) => item.result === 'completed' || item.result === 'minimum')
    const ratings = rows.flatMap((item) => item.exhaustion === null ? [] : [item.exhaustion])
    if (!ratings.length || ratings.some((value) => value > training.challengeLimit) ||
      successful.length * 100 / rows.length < training.adherence) break
    streak += 1
    start = addDays(start, -7)
  }
  return { streak, observed: weeks.size }
}

export function changePhase(data: Reinforcement, day: string, direction: 'start' | 'advance' | 'reduce') {
  const plan = data.training
  if (direction === 'advance' && !progression(data, day).ready || direction === 'reduce' && plan.phase <= 0 ||
      direction === 'start' && plan.phaseStart) return false
  plan.phase = direction === 'start' ? 0 : plan.phase + (direction === 'advance' ? 1 : -1)
  plan.phaseStart = day
  plan.history.push({ phase: plan.phase, day, change: direction })
  return true
}

export function fraction(count: number, total: number) {
  return { count, total, value: total ? 100 * count / total : null }
}

function tally<T>(rows: T[], name: (row: T) => string | null) {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const label = name(row)
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count }))
}

export function behavioralStats(workspace: Workspace, from: string, through: string) {
  const data = workspace.reinforcement
  const within = (day: string) => day >= from && day <= through
  const rows = [...new Map(data.opportunities.filter((item) => item.eligible && !item.review && within(item.day))
    .map((item) => [item.id, item])).values()]
  const aware = rows.filter((item) => item.awareness !== 'unknown')
  const timely = aware.filter((item) => item.awareness === 'timely')
  const execution = rows.filter((item) => item.execution !== 'unknown')
  const conditioned = timely.filter((item) => item.execution !== 'unknown')
  const success = (item: Opportunity) => item.execution === 'completed'
  const median = (values: number[]) => {
    values.sort((a, b) => a - b)
    const mid = Math.floor(values.length / 2)
    return values.length ? (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2 : null
  }
  const delays = rows.flatMap((item) => item.initiationMinutes != null ? [item.initiationMinutes] :
    item.startedAt ? [Math.max(0, (instant(item.startedAt) - instant(item.dueAt)) / 60_000)] : [])
  const attempts = data.attempts.filter((item) => within(item.day) && item.result !== 'rest')
  const reported = attempts.filter((item) => item.result !== 'pending')
  const delivery = new Map(data.device.deliveries.filter((item) => within(item.day)).map((item) => [item.id, item]))
  const delivered = rows.filter((item) => delivery.has(item.id))
  return {
    awareness: fraction(timely.length, aware.length), execution: fraction(conditioned.filter(success).length, conditioned.length),
    adherence: fraction(execution.filter(success).length, execution.length),
    coverage: fraction(rows.filter((item) => item.awareness !== 'unknown' || item.execution !== 'unknown').length, rows.length),
    acknowledgement: fraction(delivered.filter((item) => item.acknowledgedAt).length, delivered.length),
    dismissal: fraction(delivered.filter((item) => item.dismissedAt).length, delivered.length),
    snooze: delivered.filter((item) => item.snoozeUntil).length, initiation: median(delays), delayCount: delays.length,
    reasons: tally(rows, (item) => item.failure),
    forgotten: tally(rows.filter((item) => item.awareness === 'forgot'), (item) =>
      data.intentions.find((intention) => intention.id === item.intentionId)?.action ?? null),
    fatigue: rows.filter((item) => item.failure === 'Became accustomed to reminder' || item.cueHelpful === false).length,
    challenges: fraction(reported.filter((item) => item.result === 'completed' || item.result === 'minimum').length, reported.length),
    focus: median(workspace.sessions.filter((item) => item.endedAt && within(localDay(instant(item.startedAt), workspace.preferences?.zone ?? 'UTC'))).map((item) => item.elapsed / 60_000)),
    sustainable: sustainableWeeks(reported, through, data.training),
    attempts, rows, delivered,
  }
}
