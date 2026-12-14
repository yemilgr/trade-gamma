import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The fonts to choose from (font.ts), bundled: no network needed
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/roboto/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/600.css'
import './index.css'
import App from './App.tsx'
import { applyFont, loadFont } from './font.ts'
import { loadPrefs } from './prefsBoot.ts'

const root = document.getElementById('root')!

// The kept state is read from the backend before the page mounts: its modules read it as they load
void loadPrefs(root).then(async () => {
  await applyFont(loadFont())
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
