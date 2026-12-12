import { IntentOverview } from '../components/IntentOverview'
import { Link, useSearchParams } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { IntentAnalytics } from '../components/IntentAnalytics'
import { Directives, IntentionRules } from '../components/IntentEditors'
import { IntentExternal } from '../components/IntentExternal'
import { ExternalMemoryJourney, IntentReviews } from '../components/IntentReviews'
import { IntentionReport, QuickPick, Schedule } from '../components/IntentSchedule'
import { Training } from '../components/IntentTraining'
import { Button, Empty, Heading } from '../components/ui'
import { openOpportunity } from '../domain/reinforcement'
import type { Intention } from '../domain/reinforcementModel'

const tabs = [
  ['overview', 'Today'], ['directives', 'Directives'], ['intentions', 'If–then rules'], ['schedule', 'Schedule'],
  ['training', 'Training'], ['review', 'Reviews'], ['analytics', 'Analytics'], ['external', 'External cues'],
] as const

export default function Intentions() {
  const { data, mutate } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const row = data.reinforcement.opportunities.find((item) => item.id === params.get('event'))
  const tab = row?.review ? 'review' : params.get('tab') ?? 'overview'
  const directive = params.get('directive')
  function clear() {
    setParams((current) => {
      const next = new URLSearchParams(current)
      for (const parameter of ['event', 'quick', 'directive']) next.delete(parameter)
      return next
    }, { replace: true })
  }
  async function report(item: Intention) {
    let id = ''
    if (await mutate((draft, when) => { id = openOpportunity(draft, item, when).id }) && id) {
      setParams({ tab, event: id })
    }
  }
  return <>
    <Heading title="Intentions" description="Remember the behavior you chose and make the first step easier to take.">
      <Button tone="secondary" onClick={() => setParams({ tab, quick: '1' })}>Quick check-in</Button>
    </Heading>
    <nav className="intent-tabs" aria-label="Intentions sections">{tabs.map(([id, name]) =>
      <Link key={id} to={'/intentions?tab=' + id} aria-current={tab === id ? 'page' : undefined}>{name}</Link>)}</nav>
    {tab === 'overview' && <div className="intent-form"><IntentOverview /> <ExternalMemoryJourney /></div>}
    {tab === 'directives' && <Directives />}
    {tab === 'intentions' && <IntentionRules key={directive ?? 'rules'} directive={directive} report={(item) => void report(item)} done={clear} />}
    {tab === 'schedule' && <Schedule />}
    {tab === 'training' && <Training />}
    {tab === 'review' && <IntentReviews key={row?.id ?? 'reviews'} initial={row?.review ?? undefined} opportunityId={row?.id} />}
    {tab === 'analytics' && <IntentAnalytics />}
    {tab === 'external' && <IntentExternal />}
    {params.has('quick') && <QuickPick close={clear} report={(item) => void report(item)} />}
    {row && !row.review && <IntentionReport key={row.id} row={row} close={clear} />}
    {params.has('event') && !row && <Empty title="This cue is unavailable on this device"><Button tone="secondary" onClick={clear}>Back to Intentions</Button></Empty>}
  </>
}
