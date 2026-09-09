import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import {
  applyWorkbenchAppearance,
  readAppearancePreference,
  readSystemAppearance,
  resolveWorkbenchAppearance,
} from './presentation/appearance-preference'
import { PwaRuntimeProvider } from './pwa'
import { registerArtifactGalleryQualificationUnmount } from './performance/metrics'
import './styles/tokens.css'
import './styles/global.css'

applyWorkbenchAppearance(
  resolveWorkbenchAppearance(readAppearancePreference(), readSystemAppearance()),
)

const root = document.getElementById('root')

if (!root) {
  throw new Error('The application root element is missing.')
}

const appRoot = createRoot(root)
registerArtifactGalleryQualificationUnmount(() => appRoot.unmount())
appRoot.render(
  <PwaRuntimeProvider>
    <StrictMode>
      <App />
    </StrictMode>
  </PwaRuntimeProvider>,
)
