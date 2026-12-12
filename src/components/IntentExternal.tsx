import { useState } from 'react'
import { useWorkspace } from '../app/workspace'
import { activeDirectives, activeIntentions } from '../domain/reinforcement'
import { download } from '../services/database'
import { Button, Field, PanelTitle } from './ui'

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] ?? character))

function printPage(title: string, rows: string[], compact: boolean) {
  const content = rows.map((line) => `<li><span aria-hidden="true">□</span> ${escape(line)}</li>`).join('')
  download('lock-it-' + title.toLowerCase().replaceAll(' ', '-') + '.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title><style>
    body{margin:2rem auto;padding:1.5rem;max-width:${compact ? '26' : '45'}rem;color:#152437;background:#fff;font:19px/1.5 system-ui,sans-serif}h1{font-size:1.6em}ul{padding:0;list-style:none}li{padding:.8em 0;border-bottom:1px solid #c5ced9;break-inside:avoid}span{margin-right:.3rem}@media print{body{margin:0;padding:1rem}p{display:none}}
    </style><main><h1>${escape(title)}</h1><p>Use your browser’s Print command or choose Save as PDF.</p><ul>${content}</ul></main></html>`, 'text/html')
}

function wallpaper(title: string, rows: string[], mobile: boolean) {
  const canvas = document.createElement('canvas')
  const width = mobile ? 1170 : 1920
  const height = mobile ? 2532 : 1080
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return
  const background = context.createLinearGradient(0, 0, width, height)
  background.addColorStop(0, '#121e33'); background.addColorStop(1, '#203755')
  context.fillStyle = background; context.fillRect(0, 0, width, height)
  const x = mobile ? 110 : 210
  let y = mobile ? 760 : 200
  context.fillStyle = '#a0c7ff'; context.font = '600 66px sans-serif'
  context.fillText(title, x, y, width - 2 * x)
  y += 105
  context.font = '43px sans-serif'; context.fillStyle = '#eff6ff'
  for (const row of rows.slice(0, 5)) {
    let line = ''
    for (const word of row.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (context.measureText(next).width > width - 2 * x && line) {
        context.fillText(line, x, y, width - 2 * x); y += 57; line = word
      } else line = next
      if (y > height - 150) break
    }
    if (y > height - 150) break
    context.fillText(line, x, y, width - 2 * x); y += 92
  }
  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png'); link.download = `lock-it-${mobile ? 'mobile' : 'desktop'}-wallpaper.png`; link.click()
}

const mobileTools = [
  ['Reminders', 'Create a reminder and paste the action. Add the suggested time or pick a location that fits.', 'https://support.apple.com/en-us/102484'],
  ['Focus', 'In iPhone Settings, choose a Focus. Set a schedule for the time, location, or app you want to use.', 'https://support.apple.com/en-us/guide/iphone/iph5c3f5b77b/ios'],
  ['Shortcuts', 'Create a personal automation with a supported trigger and add a Show Notification action. Paste your cue text.', 'https://support.apple.com/guide/shortcuts/apd932ff833f/ios'],
  ['Screen Time', 'Set a Downtime schedule or app limit when a quieter environment would help.', 'https://support.apple.com/guide/iphone/set-schedules-with-screen-time-iphb0c7313c9/ios'],
] as const

export function IntentExternal() {
  const { reinforcement } = useWorkspace((state) => state.data)
  const directives = activeDirectives(reinforcement)
  const intentions = activeIntentions(reinforcement)
  const lastReview = reinforcement.reviews.filter((item) => item.kind === 'evening').sort((a, b) => b.day.localeCompare(a.day))[0]
  const [selected, setSelected] = useState(intentions[0]?.id ?? '')
  const [copied, setCopied] = useState('')
  const [card, setCard] = useState('desk')
  const item = intentions.find((rule) => rule.id === selected)
  const text = item ? `When ${item.situation}, I will ${item.action}.${item.minimum ? '\nMinimum action: ' + item.minimum : ''}` : ''
  const recommended = item?.trigger === 'time' ? item.time : reinforcement.settings.morning
  const rows = directives.map((directive) => directive.title)
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setCopied('Copied.') }
    catch { setCopied('Select the field text to copy it manually.') }
  }
  return <div className="intent-grid">
    <section className="panel intent-panel"><PanelTitle title="Print or save a private cue" />
      <div className="intent-form">
        <Field label="Card placement"><select value={card} onChange={(e) => setCard(e.target.value)}><option value="desk">Desk card</option><option value="bedside">Bedside card</option></select></Field>
        {!rows.length && <p className="muted">Create or activate a directive to export it.</p>}
        <div className="button-row"><Button tone="secondary" disabled={!rows.length} onClick={() => printPage(card === 'bedside' ? 'Bedside directives' : 'Desk directives', directives.map((rule) => rule.title + (rule.description ? ' — ' + rule.description : '')), true)}>Download printable card</Button>
          <Button tone="secondary" disabled={!lastReview?.preparation.length && !rows.length} onClick={() => printPage('Morning checklist', lastReview?.preparation.length ? lastReview.preparation : rows, false)}>Download checklist</Button></div>
        <div className="button-row"><Button tone="secondary" disabled={!rows.length} onClick={() => wallpaper('Personal directives', rows, false)}>Desktop wallpaper PNG</Button>
          <Button tone="secondary" disabled={!rows.length} onClick={() => wallpaper('Personal directives', rows, true)}>Phone wallpaper PNG</Button></div>
        <p className="muted">Open a downloaded card or checklist in your browser to print it. Apply your wallpaper through your device’s settings.</p>
      </div>
    </section>
    <section className="panel intent-panel"><PanelTitle title="Mobile Companion" />
      <div className="intent-form"><p>Set up a cue on your iPhone using its built-in apps. Use the text and time below to create it manually.</p>
        <Field label="Intention to copy"><select value={selected} onChange={(e) => setSelected(e.target.value)}><option value="">Choose an intention</option>{intentions.map((rule) => <option value={rule.id} key={rule.id}>{rule.action}</option>)}</select></Field>
        <Field label="Reminder text"><textarea rows={3} readOnly value={text} /></Field>
        <Field label="Suggested local time"><input readOnly value={recommended} /></Field>
        <div className="button-row"><Button tone="secondary" disabled={!text} onClick={() => void copy(text)}>Copy reminder</Button><Button tone="quiet" onClick={() => void copy(recommended)}>Copy time</Button></div>
        <output>{copied}</output>
        <div className="intent-list">{mobileTools.map(([name, instructions, url]) => <article key={name}><div><h3><a href={url} target="_blank" rel="noreferrer">Apple {name} instructions</a></h3><p>{instructions}</p></div></article>)}</div>
      </div>
    </section>
  </div>
}
