import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './theme.css'
import './index.css'
import App from './App.tsx'
import { registerSW } from 'virtual:pwa-register'
import { reloadWhenSafe, watchForUpdates } from './lib/updates'
import './lib/useInstall'

// Installed copies must not lag behind deploys: look for a new version whenever the app is shown, and reload into
// it as soon as it has been downloaded (after the user stops typing, if they are mid-form).
registerSW({
  immediate: true,
  onNeedReload: () => reloadWhenSafe(),
  onRegisteredSW: (_url, reg) => { if (reg) watchForUpdates(reg) },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
