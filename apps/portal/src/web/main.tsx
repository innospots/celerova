import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'pactor-app/styles.css'
import '@pactor-pro/components/tokens.css'
import '@pactor-pro/components/styles.css'
import '@pactor-pro/blocks/tokens.css'
import '@pactor-pro/blocks/styles.css'
import './styles/tokens.css'
import './styles/global.css'
import { loadRuntimeCookieNames } from '@comlino/ui-modules'
import { App } from './host/App.js'

void loadRuntimeCookieNames().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
