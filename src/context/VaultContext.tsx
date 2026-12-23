import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createVaultSession, type VaultApi } from '../session/vault-session'

export type { KeysInfo, LoginOptions, ReplaceInput, VaultLockReason } from '../session/vault-session'

const VaultContext = createContext<VaultApi | null>(null)

export function VaultProvider({ children }: { children: ReactNode }) {
  const [session] = useState(createVaultSession)
  const state = useSyncExternalStore(session.subscribe, session.getState)
  useEffect(() => session.start(), [session])
  const value = useMemo(() => ({ ...session, ...state }), [session, state])
  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
}

export function useVault(): VaultApi {
  const value = useContext(VaultContext)
  if (!value) throw new Error('Vault provider is missing')
  return value
}
