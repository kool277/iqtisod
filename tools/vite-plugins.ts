import type { Plugin } from 'vite'
import type { BuildInfo } from './build-info.ts'

export const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// frame-ancestors is ignored in a <meta> policy; src/main.tsx refuses to run inside a frame instead.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  'upgrade-insecure-requests',
  "require-trusted-types-for 'script'",
  'trusted-types default',
].join('; ')

/** `policy` is for a build served from somewhere else than the site, such as the phone apps. */
export function releaseMetadata(info: BuildInfo, policy = CONTENT_SECURITY_POLICY): Plugin {
  return {
    name: 'moliya-release-metadata',
    apply: 'build',
    // The policy must precede every script, and the charset must stay within the first 1024 bytes.
    transformIndexHtml(html) {
      return {
        html: html.replace(/\s*<meta charset="UTF-8" \/>/, ''),
        tags: [
          { tag: 'meta', attrs: { charset: 'UTF-8' }, injectTo: 'head-prepend' },
          { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
          { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
          { tag: 'meta', attrs: { name: 'moliya-version', content: `${info.version}+${info.commit}` }, injectTo: 'head' },
        ],
      }
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify(info, null, 2)}\n` })
    },
  }
}

const SQLITE_ENTRY = /@sqlite\.org[\\/]sqlite-wasm[\\/]dist[\\/]index\.mjs$/
const SQLITE_UNUSED_WORKERS = ['sqlite3-opfs-async-proxy.js', 'sqlite3-worker1.mjs']
const SQLITE_WORKER_STUB = '(() => { throw new Error("This SQLite worker is not shipped") })()'

/** The database stays in memory on the main thread, so the OPFS proxy and the worker1 promiser are never started; without this Vite still ships both. */
export function dropSqliteWorkers(): Plugin {
  return {
    name: 'jaybi-drop-sqlite-workers',
    enforce: 'pre',
    transform(code, id) {
      if (!SQLITE_ENTRY.test(id)) return null
      let out = code
      for (const file of SQLITE_UNUSED_WORKERS) {
        const reference = `new URL("${file}", import.meta.url)`
        if (!out.includes(reference)) this.error(`@sqlite.org/sqlite-wasm no longer loads ${file} as expected; review dropSqliteWorkers`)
        out = out.replaceAll(reference, SQLITE_WORKER_STUB)
      }
      return { code: out, map: null }
    },
  }
}
