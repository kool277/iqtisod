import { RETURN_PARAM, loginPathFor, returnPath } from '@core/lib/return-to'
import type { Status, VaultLockReason } from '@core/session/vault-session'

export const ACCOUNT_PATH = '/app/account'

/**
 * Where `url` leads while the vault is in `status`; `url` itself when it may be shown. The same rules as the desktop
 * app: a page left by an idle lock or opened while locked is reopened after sign-in, and **Lock** ends the visit.
 */
export function placeFor(url: string, status: Status, lockReason: VaultLockReason | null, mustChangePassword = false): string {
  const mark = url.indexOf('?')
  const path = mark === -1 ? url : url.slice(0, mark)
  const search = mark === -1 ? '' : url.slice(mark)
  const inApp = path === '/app' || path.startsWith('/app/')
  switch (status) {
    case 'setup':
      return path === '/setup' || path === '/register' ? url : '/setup'
    case 'locked':
    case 'trust':
    case 'challenge':
      if (path === '/login' || (path === '/register' && status === 'locked')) return url
      return inApp && lockReason !== 'manual' ? loginPathFor(path, search) : '/login'
    case 'ready':
      if (mustChangePassword) return path === ACCOUNT_PATH ? url : ACCOUNT_PATH
      if (inApp) return url
      return (path === '/login' && returnPath(new URLSearchParams(search).get(RETURN_PARAM))) || '/app'
    default:
      return url
  }
}
