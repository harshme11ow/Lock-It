import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import { App } from './app/App'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { desktop } from './services/native'
import { IntentWidget } from './components/IntentWidget'

const widget = desktop && getCurrentWebviewWindow().label === 'intentions-panel'
createRoot(document.getElementById('root')!).render(widget ? <IntentWidget /> : <HashRouter><App /></HashRouter>)
