import { MessageCircle, RotateCcw, Send } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useWorkspace } from '../app/workspace'
import { formatTime } from '../domain/calendar'
import { beginChatCorrection, canExplainReply, checkInChat, replyToCheckIn, restartCheckInChat } from '../domain/checkInConversation'
import { coachContext } from '../domain/coachContext'
import { instant, outcomes, type Check } from '../domain/model'
import { evaluateRules, optionalCoach, withFallback } from '../services/ai'
import { Button, ErrorText, Modal } from './ui'

function CoachMessage({ text, animate }: { text: string; animate: boolean }) {
  const characters = Array.from(text)
  const [visible, setVisible] = useState(animate ? 0 : characters.length)

  useEffect(() => {
    if (!animate) return
    const start = performance.now()
    const speed = Math.max(1, Math.ceil(characters.length / 45))
    const timer = window.setInterval(() => {
      const revealed = Math.min(characters.length, Math.ceil((performance.now() - start) / 18) * speed)
      setVisible(revealed)
      if (revealed >= characters.length) window.clearInterval(timer)
    }, 18)
    return () => window.clearInterval(timer)
  }, [animate, characters.length])

  if (!animate || visible >= characters.length) return <p>{text}</p>
  return <p><span className="sr-only">{text}</span><span aria-hidden="true">{characters.slice(0, visible).join('')}<span className="coach-chat-caret" /></span></p>
}

export function CheckInChat({ check, close, recover }: { check: Check; close: () => void; recover: (check: Check) => void }) {
  const { data, mutate } = useWorkspace()
  const prefs = data.preferences!
  const commitment = coachContext(data, check).commitment
  const chat = checkInChat(check, prefs)
  const [draftReply, setDraftReply] = useState('')
  const [pending, setPending] = useState(false)
  const [coachBusy, setCoachBusy] = useState(false)
  const [advisory, setAdvisory] = useState('')
  const [error, setError] = useState('')
  const composer = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const messages = useRef<HTMLOListElement>(null)
  const request = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  const sending = useRef(false)
  const finished = chat.prompt === 'finished'
  const lastId = chat.messages.at(-1)?.id
  const initialLastId = useRef(check.chat || check.answers ? lastId : undefined)
  const reduceMotion = prefs.lowMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const quickReplies = chat.prompt === 'outcome' ? outcomes : chat.prompt === 'task' ? ['Yes', 'No'] : []
  const repliesSent = chat.messages.some((entry) => entry.speaker === 'user')
  const canRecover = finished && check.answers && ['Missed', 'Partial', 'Rescheduled'].includes(check.answers.outcome)
    && !data.recovery.some((entry) => entry.checkId === check.id)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; request.current?.abort() }
  }, [])
  useEffect(() => {
    if (!finished) composer.current?.focus()
  }, [finished, lastId])
  useEffect(() => {
    const log = transcript.current
    const list = messages.current
    if (!log || !list) return
    const scrollToLatest = () => { log.scrollTop = log.scrollHeight }
    scrollToLatest()
    const observer = new ResizeObserver(scrollToLatest)
    observer.observe(list)
    return () => observer.disconnect()
  }, [lastId, advisory])

  async function addAdvisory() {
    const current = useWorkspace.getState().data
    const saved = current.checks.find((entry) => entry.id === check.id)
    if (prefs.ai.provider !== 'ollama' || !saved?.answers || saved.status !== 'submitted' || saved.overrideReason) return
    const controller = new AbortController()
    request.current = controller
    setCoachBusy(true)
    try {
      const rules = evaluateRules(saved.answers, prefs)
      const answers = saved.answers
      const result = await withFallback(() => optionalCoach(prefs)
        .evaluateResponse(answers, prefs, controller.signal, coachContext(current, saved)), rules, controller.signal)
      if (!controller.signal.aborted && result !== rules && result.feedback !== rules.feedback) setAdvisory(result.feedback)
    } catch { /* Closing the chat cancels optional coaching. */ }
    finally { if (!controller.signal.aborted) setCoachBusy(false) }
  }

  async function send(text: string) {
    const reply = text.trim()
    if (finished || !reply || sending.current) return
    sending.current = true
    setPending(true)
    setError('')
    const success = await mutate((workspace, now) => { replyToCheckIn(workspace, check.id, reply, now) })
    sending.current = false
    if (!mounted.current) return
    setPending(false)
    if (!success) { setError(useWorkspace.getState().error); return }
    setDraftReply('')
    if (useWorkspace.getState().data.checks.find((entry) => entry.id === check.id)?.chat?.prompt === 'finished') {
      void addAdvisory()
    }
  }

  async function edit(restart: boolean) {
    if (sending.current) return
    sending.current = true
    setPending(true)
    setError('')
    request.current?.abort()
    setCoachBusy(false)
    setAdvisory('')
    const success = await mutate((workspace) => {
      if (restart) restartCheckInChat(workspace, check.id)
      else beginChatCorrection(workspace, check.id)
    })
    sending.current = false
    if (!mounted.current) return
    setPending(false)
    if (success) setDraftReply('')
    else setError(useWorkspace.getState().error)
  }

  function handleEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send(draftReply)
    }
  }

  return <Modal title={commitment?.title ?? 'Progress check-in'} close={close}>
    <div className="coach-chat">
      {commitment && (commitment.deadline || commitment.criteria) && <div className="coach-chat-context">
        {commitment.deadline && <p><strong>Due</strong> · {Number.isFinite(instant(commitment.deadline)) ? formatTime(commitment.deadline, prefs) : commitment.deadline}</p>}
        {commitment.criteria && <p><strong>Done when</strong> · {commitment.criteria}</p>}
      </div>}
      {check.recoveredAt && <p className="muted">Recovered after a gap. This check-in is available for review without a point deduction.</p>}
      <div className="coach-chat-log" role="log" aria-label="Coach conversation" ref={transcript} tabIndex={0}>
        <ol ref={messages}>
          {chat.messages.map((message) => <li key={message.id} className={'coach-chat-message from-' + message.speaker}>
            {message.speaker === 'coach' && <span className="coach-chat-avatar" aria-hidden="true"><MessageCircle size={15} /></span>}
            <div className="coach-chat-bubble"><span className="sr-only">{message.speaker === 'coach' ? 'Coach: ' : 'You: '}</span>
              {message.speaker === 'coach' ? <CoachMessage text={message.text}
                animate={!reduceMotion && message.id === lastId && message.id !== initialLastId.current && !advisory} /> : <p>{message.text}</p>}
            </div>
          </li>)}
          {advisory && <li className="coach-chat-message from-coach"><span className="coach-chat-avatar" aria-hidden="true"><MessageCircle size={15} /></span>
            <div className="coach-chat-bubble"><span className="sr-only">Coach: </span><CoachMessage text={advisory} animate={!reduceMotion} /></div>
          </li>}
        </ol>
      </div>
      <ErrorText>{error}</ErrorText>
      {finished ? <div className="coach-chat-footer">
        <div className="coach-chat-status" role="status">{coachBusy ? 'Coach is preparing feedback…' : 'Check-in recorded'}</div>
        <div className="button-row">
          <Button tone="quiet" onClick={() => void edit(false)} disabled={pending}>Correct response</Button>
          {canRecover && <Button tone="secondary" onClick={() => recover(check)}><RotateCcw size={15} /> Plan recovery</Button>}
          <Button onClick={close}>Done</Button>
        </div>
      </div> : <form className="coach-chat-composer" onSubmit={(event) => { event.preventDefault(); void send(draftReply) }}>
        {quickReplies.length > 0 && <div className="coach-chat-suggestions" aria-label="Suggested replies">
          {quickReplies.map((reply) => <Button key={reply} tone="secondary" disabled={pending} onClick={() => void send(reply)}>{reply}</Button>)}
        </div>}
        <div className="coach-chat-input">
          <textarea ref={composer} rows={2} aria-label="Message the coach" placeholder="Message the coach…" value={draftReply}
            maxLength={4000} onChange={(event) => setDraftReply(event.target.value)} onKeyDown={handleEnter} readOnly={pending} />
          <Button type="submit" aria-label="Send reply" disabled={pending || !draftReply.trim()}><Send size={17} /></Button>
        </div>
        {chat.prompt === 'when' && <p className="muted">For example, “in 30 minutes” or “tomorrow at 9 am”.</p>}
        {chat.prompt === 'detail' && chat.answers.outcome !== 'Missed' && <p className="muted">Include a result in the same reply with “; result: …”.</p>}
        {chat.prompt === 'next' && chat.answers.outcome !== 'Completed' && <p className="muted">Include a start time in the same reply with “; start: in 30 minutes”.</p>}
        {(repliesSent || canExplainReply(check, chat)) && <div className="button-row coach-chat-actions">
          {canExplainReply(check, chat) && <Button tone="quiet" disabled={pending} onClick={() => void edit(false)}>Explain my answer</Button>}
          {repliesSent && <Button tone="quiet" disabled={pending} onClick={() => void edit(true)}>{check.status === 'submitted' ? 'Cancel correction' : 'Start over'}</Button>}
        </div>}
      </form>}
    </div>
  </Modal>
}
