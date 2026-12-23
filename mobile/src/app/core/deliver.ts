import { downloadFile } from '@core/lib/download'

/** Base64 is written in slices of this many bytes: a multiple of three, so no slice needs padding but the last. */
const SLICE = 3 * 1024 * 1024

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('read'))
    reader.readAsDataURL(blob)
  })
}

/** The private cache folder files are shared from. */
const FOLDER = 'share'

/** Removes the files of earlier shares. Not done right after one: the app that receives a file may still be reading it. */
export async function clearShared(): Promise<void> {
  if (!__NATIVE__) return
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  await Filesystem.rmdir({ path: FOLDER, directory: Directory.Cache, recursive: true }).catch(() => undefined)
}

/**
 * Hands a file to the person. A web view cannot download, so the phone apps write it to their private cache and open
 * the share sheet; the next share or start of the app removes it. Resolves to false when the sheet was closed without
 * choosing anything.
 */
export async function deliverFile(content: Uint8Array | Blob, name: string, type: string): Promise<boolean> {
  if (!__NATIVE__) {
    downloadFile(content, name, type)
    return true
  }
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  await clearShared()
  const blob = content instanceof Blob ? content : new Blob([content as BlobPart], { type })
  const file = { path: `${FOLDER}/${name}`, directory: Directory.Cache }
  await Filesystem.writeFile({ ...file, data: await base64Of(blob.slice(0, SLICE)), recursive: true })
  for (let start = SLICE; start < blob.size; start += SLICE) {
    await Filesystem.appendFile({ ...file, data: await base64Of(blob.slice(start, start + SLICE)) })
  }
  const { uri } = await Filesystem.getUri(file)
  try {
    await Share.share({ files: [uri] })
    return true
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return false
    throw error
  }
}
