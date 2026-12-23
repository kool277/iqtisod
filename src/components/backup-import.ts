import { useEffect, useState } from 'react'
import { measureCapacity, readBackupFile } from '../lib/backup-file'
import type { Capacity } from '../lib/capacity'

export { BackupTooLargeError, budgetText, declaresChunkedBackup, tooLargeText } from '../lib/backup-file'

/** The device budget for restoring a backup, measured when the picker appears and again for each file chosen. */
export function useBackupImport() {
  const [capacity, setCapacity] = useState<Capacity | null>(null)

  useEffect(() => {
    let live = true
    void measureCapacity().then((value) => live && setCapacity(value), () => undefined)
    return () => {
      live = false
    }
  }, [])

  return { capacity, readFile: (file: File) => readBackupFile(file, setCapacity) }
}
