import { build } from 'esbuild'

const common = { bundle: true, sourcemap: true, logLevel: 'warning' }
await Promise.all([
  build({ ...common, platform: 'node', target: 'node24', format: 'esm', external: ['electron'], entryPoints: ['src/main.ts'], outfile: 'dist/main.mjs' }),
  build({ ...common, platform: 'node', target: 'node24', format: 'cjs', external: ['electron'], entryPoints: ['src/preload.ts'], outfile: 'dist/preload.cjs' }),
  build({ ...common, platform: 'browser', target: 'chrome140', format: 'iife', entryPoints: ['ui/window.ts'], outfile: 'dist/window.js' }),
])
