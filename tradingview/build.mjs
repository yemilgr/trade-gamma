// Builds the extension into dist/, the folder Chrome's "Load unpacked" takes:
// one script per context (the page's, the bridge, the service worker, the popup), the manifest and
// the popup's page.
// With --watch it rebuilds on each change; the extension still has to be reloaded in chrome://extensions.
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import * as esbuild from 'esbuild'

const watch = process.argv.includes('--watch')

rmSync('dist', { recursive: true, force: true })
mkdirSync('dist')
cpSync('public', 'dist', { recursive: true })

const options = {
  entryPoints: { main: 'src/main.ts', bridge: 'src/bridge.ts', sw: 'src/sw.ts', popup: 'src/popup.ts' },
  outdir: 'dist',
  bundle: true,
  // Content scripts can't be modules; each script stands alone
  format: 'iife',
  target: 'chrome120',
  logLevel: 'info',
}

if (watch) {
  const context = await esbuild.context(options)
  await context.watch()
} else {
  await esbuild.build(options)
}
