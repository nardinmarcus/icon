import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { PwaRuntimeProvider } from './pwa'
import './styles/tokens.css'
import './styles/global.css'

const root = document.getElementById('root')

if (!root) {
  throw new Error('The application root element is missing.')
}

createRoot(root).render(
  <PwaRuntimeProvider>
    <StrictMode>
      <App />
    </StrictMode>
  </PwaRuntimeProvider>,
)
