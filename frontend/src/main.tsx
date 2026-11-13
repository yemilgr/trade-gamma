import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { loadPrefs } from './prefsBoot.ts'

const root = document.getElementById('root')!

// The kept state is read from the backend before the page mounts: its modules read it as they load
void loadPrefs(root).then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
