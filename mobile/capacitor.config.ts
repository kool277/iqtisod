import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'uz.jaybi.app',
  appName: 'Jaybi',
  webDir: 'www',
  // Capacitor logs every plugin call with its arguments, and a shared file is one of them.
  loggingBehavior: 'none',
}

export default config
