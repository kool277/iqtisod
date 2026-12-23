import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import angular from '@analogjs/vite-plugin-angular'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { buildDefines, buildInfo } from '../tools/build-info.ts'
import { CONTENT_SECURITY_POLICY, dropSqliteWorkers, isolationHeaders, releaseMetadata } from '../tools/vite-plugins.ts'

const repo = fileURLToPath(new URL('..', import.meta.url))

/** The packaged apps are served from the phone itself, so the rates are the one thing they fetch from the site.
 * iPhone serves the app from capacitor://localhost, which `'self'` is not certain to cover. */
const NATIVE_POLICY = CONTENT_SECURITY_POLICY.replaceAll("'self'", "'self' capacitor://localhost")
  .replace('connect-src', 'connect-src https://jaybi.uz')
  .replace('upgrade-insecure-requests; ', '')

/**
 * The same first scripts as the site: Trusted Types and frame detection, then cross-origin isolation. A packaged app
 * needs no isolation worker, and iOS has no service workers there.
 */
function siteScripts(native: boolean): Plugin {
  const files = native ? ['coi-config.js'] : ['coi-config.js', 'coi-serviceworker.js']
  return {
    name: 'jaybi-site-scripts',
    apply: 'build',
    transformIndexHtml: () => files.map((file) => ({ tag: 'script', attrs: { src: `./${file}` }, injectTo: 'head' as const })),
    generateBundle() {
      for (const file of files) this.emitFile({ type: 'asset', fileName: file, source: readFileSync(`${repo}/public/${file}`) })
    },
  }
}

export default defineConfig(({ mode }) => {
  const native = mode === 'native'
  const info = buildInfo()
  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    // Relative: the web build is served at /m/, the packaged one at the root of the app.
    base: './',
    define: { ...buildDefines(info), __NATIVE__: JSON.stringify(native) },
    plugins: [
      dropSqliteWorkers(),
      angular({ tsconfig: fileURLToPath(new URL('./tsconfig.build.json', import.meta.url)) }),
      tailwindcss(),
      siteScripts(native),
      releaseMetadata(info, native ? NATIVE_POLICY : CONTENT_SECURITY_POLICY),
    ],
    resolve: { alias: { '@core': `${repo}/src` } },
    optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
    worker: { format: 'es' as const },
    build: { target: 'es2022', outDir: native ? 'www' : '../dist/m', emptyOutDir: true, chunkSizeWarningLimit: 600 },
    server: { port: 5174, headers: isolationHeaders, fs: { allow: [repo] } },
    preview: { port: 4174, headers: isolationHeaders },
  }
})
