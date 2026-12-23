/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_V2_KEYS?: string
}

declare const __APP_VERSION__: string
declare const __BUILD_COMMIT__: string
declare const __BUILD_DATE__: string
/** True only in the build packaged into the Android and iPhone apps. */
declare const __NATIVE__: boolean

interface Window {
  __moliyaFramed?: boolean
}
