/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const SINGLE_FACTORY = fileURLToPath(new URL('./src/worker/factory.single.ts', import.meta.url))

/** In the single-file build, create the parse worker from an inlined blob instead of a separate file. */
function inlineWorkerFactory(): Plugin {
  return {
    name: 'mapscope-inline-worker-factory',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './factory.ts' && importer && /[\\/]src[\\/]worker[\\/]client\.ts$/.test(importer)) return SINGLE_FACTORY
      return null
    },
  }
}

/** In the single-file build, embed the favicon as a data URI so the HTML needs no other file. */
function inlineFavicon(): Plugin {
  return {
    name: 'mapscope-inline-favicon',
    transformIndexHtml(html) {
      const svg = readFileSync(fileURLToPath(new URL('./public/favicon.svg', import.meta.url)), 'utf8')
      return html.replace('href="./favicon.svg"', `href="data:image/svg+xml,${encodeURIComponent(svg)}"`)
    },
  }
}

const ROOT = fileURLToPath(new URL('.', import.meta.url))

/**
 * Dev server only: Vite treats any "*.map" request as a JavaScript source map
 * and answers with JSON, so `import x from '/samples/a.map?raw'` would fail.
 * Serve bundled sample maps as raw-text modules before that happens.
 */
function serveSampleMaps(): Plugin {
  return {
    name: 'mapscope-sample-maps',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/^\/samples\/([\w.\-/]+\.map)\?(?:import&)?raw(?:&|$)/)
        if (!m || m[1].includes('..')) return next()
        try {
          const text = readFileSync(`${ROOT}samples/${m[1]}`, 'latin1')
          res.setHeader('Content-Type', 'text/javascript')
          res.setHeader('Cache-Control', 'no-cache')
          res.end(`export default ${JSON.stringify(text)}`)
        } catch {
          next()
        }
      })
    },
  }
}

// `npm run build`         → dist/          (static site, deploy anywhere)
// `npm run build:single`  → dist-single/   (one self-contained HTML file, works from file://)
export default defineConfig(({ mode }) => {
  const single = mode === 'single'
  return {
    base: './',
    plugins: [react(), serveSampleMaps(), ...(single ? [inlineWorkerFactory(), inlineFavicon(), viteSingleFile()] : [])],
    /* the single file must not depend on anything next to it */
    publicDir: single ? false : 'public',
    worker: { format: 'es' },
    build: {
      outDir: single ? 'dist-single' : 'dist',
      target: 'es2022',
      /* the bundled example maps are large text chunks, loaded only on demand */
      chunkSizeWarningLimit: 3072,
    },
    test: {
      include: ['src/**/*.test.ts', 'cli/**/*.test.ts'],
      environment: 'node',
      testTimeout: 60_000,
    },
  }
})
