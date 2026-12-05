import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/styles/global.css'
import { App } from './app/App.tsx'
import { applyTheme, useApp } from './app/store.ts'

applyTheme(useApp.getState().theme)
if (typeof matchMedia !== 'undefined') {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (useApp.getState().theme === 'system') applyTheme('system')
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
