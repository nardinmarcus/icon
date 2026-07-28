/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

declare const __APP_VERSION__: string

interface Window {
  __ICON_E2E_PWA_UPDATE_AVAILABLE__?: boolean
}
