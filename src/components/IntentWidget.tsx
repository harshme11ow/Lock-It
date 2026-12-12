import { useEffect, useState } from 'react'
import { getIntentPanel, openIntentionsMain, type IntentPanelSnapshot } from '../services/native'
import { Button } from './ui'

export function IntentWidget() {
  const [value, setValue] = useState<IntentPanelSnapshot | null>(null)
  useEffect(() => {
    let ended = false
    const read = () => { void getIntentPanel().then((snapshot) => { if (!ended) setValue(snapshot) }).catch(() => undefined) }
    read()
    const interval = window.setInterval(read, 5000)
    return () => { ended = true; window.clearInterval(interval) }
  }, [])
  return <main className="intent-widget">
    {value?.directive && <small>{value.directive}</small>}
    <h1>{value?.action || 'Intentions'}</h1>
    {value?.minimum && <p>{value.minimum}</p>}
    {value?.challenge && <p>{value.challenge}</p>}
    <small>{value?.status === 'Reminders active' ? value.next : value?.status || 'Open your private workspace to see the next action.'}</small>
    <Button tone="secondary" onClick={() => void openIntentionsMain()}>Quick check-in</Button>
  </main>
}
