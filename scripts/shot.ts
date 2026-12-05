/**
 * Screenshot helper for visual QA.
 *
 *   node scripts/shot.ts --out /tmp/x.png [--map samples/gnu-ld/x.map] [--view memory]
 *        [--theme light|dark] [--width 1440] [--height 900] [--full] [--wait 400]
 *        [--click "css selector"]... [--hover "css selector"] [--baseline other.map]
 *
 * Starts a throwaway Vite dev server on a free port, opens the app in headless
 * Chromium, optionally loads a map (and a baseline for Compare), switches view
 * and theme, and writes a PNG. Prints console errors from the page.
 */
import { chromium } from '@playwright/test'
import { resolve } from 'node:path'
import { createServer } from 'vite'

interface Args {
  out: string
  map?: string
  baseline?: string
  view?: string
  theme: 'light' | 'dark'
  width: number
  height: number
  full: boolean
  wait: number
  click: string[]
  hover?: string
}

function parseArgs(argv: string[]): Args {
  const a: Args = { out: 'shot.png', theme: 'light', width: 1440, height: 900, full: false, wait: 400, click: [] }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = argv[i + 1]
    switch (k) {
      case '--out': a.out = v; i++; break
      case '--map': a.map = v; i++; break
      case '--baseline': a.baseline = v; i++; break
      case '--view': a.view = v; i++; break
      case '--theme': a.theme = v === 'dark' ? 'dark' : 'light'; i++; break
      case '--width': a.width = Number(v); i++; break
      case '--height': a.height = Number(v); i++; break
      case '--wait': a.wait = Number(v); i++; break
      case '--click': a.click.push(v); i++; break
      case '--hover': a.hover = v; i++; break
      case '--full': a.full = true; break
    }
  }
  return a
}

const args = parseArgs(process.argv.slice(2))
const root = resolve(import.meta.dirname, '..')
const server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false, host: '127.0.0.1' } })
await server.listen()
const url = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5173/'

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: args.width, height: args.height }, deviceScaleFactor: 2, colorScheme: args.theme })
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.addInitScript((theme) => localStorage.setItem('mapscope.theme', theme), args.theme)
  await page.goto(url)
  await page.waitForLoadState('networkidle')

  if (args.map) {
    await page.locator('input[type=file]').first().setInputFiles(resolve(root, args.map))
    await page.waitForSelector('nav[aria-label="Analysis views"]', { timeout: 60_000 })
  }
  if (args.view) {
    await page.evaluate((v) => {
      ;(globalThis as unknown as { location: { hash: string } }).location.hash = `#/${v}`
    }, args.view)
    await page.waitForTimeout(150)
  }
  if (args.baseline) {
    // The Compare view is code-split: wait until its own file input is mounted.
    await page.waitForSelector('[data-baseline-input]', { state: 'attached', timeout: 30_000 })
    await page.locator('[data-baseline-input]').setInputFiles(resolve(root, args.baseline))
    await page.waitForTimeout(1500)
  }
  for (const sel of args.click) {
    await page.locator(sel).first().click()
    await page.waitForTimeout(250)
  }
  if (args.hover) await page.locator(args.hover).first().hover()
  await page.waitForTimeout(args.wait)
  await page.screenshot({ path: resolve(args.out), fullPage: args.full })
  console.log(`saved ${resolve(args.out)}`)
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'))
} finally {
  await browser.close()
  await server.close()
}
