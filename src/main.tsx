import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import { App } from './app/App'

createRoot(document.getElementById('root')!).render(<HashRouter><App /></HashRouter>)
