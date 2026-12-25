import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('#root is missing from index.html')

// Dev-only pipeline check at /?selftest=1. The guard is statically false in a
// production build, so the module is never bundled.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('selftest') === '1') {
  void import('./dev/selftest').then((module) => module.runSelfTest(container))
} else {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
