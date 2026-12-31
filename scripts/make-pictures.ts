/** Takes the picture shown with links to the site, and those in README.md. Run with: npm run pictures [name...] */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
interface Picture { file: string; go?: [group: string, id: string]; width: number; height: number; show: string; zoom?: number; menu?: string; phone?: boolean }
const NAME = '#sky, .where';
const HONEST = '#sky, .where, #simulated';
const ALL = 'body > *';
const PICTURES: Record<string, Picture> = {
  share: { file: 'public/share.jpg', go: ['clusters', 'pleiades'], width: 1200, height: 627, show: NAME },
  hero: { file: 'docs/images/hero.jpg', go: ['clusters', 'pleiades'], width: 1600, height: 700, show: '#sky' },
  orion: { file: 'docs/images/orion.jpg', go: ['nebulae', 'orion'], width: 960, height: 600, show: HONEST },
  core: { file: 'docs/images/core.jpg', go: ['wonders', 'core'], width: 960, height: 600, show: HONEST, zoom: 3 },
  clouds: { file: 'docs/images/tarantula.jpg', go: ['galaxies', 'lmc-tarantula'], width: 960, height: 600, show: HONEST },
  scorpius: { file: 'docs/images/scorpius.jpg', go: ['clusters', 'scorpius'], width: 960, height: 600, show: HONEST },
  map: { file: 'docs/images/map.jpg', width: 1280, height: 800, show: ALL, menu: 'nebulae' },
  phone: { file: 'docs/images/phone.jpg', go: ['wonders', 'trappist'], width: 390, height: 800, show: ALL, phone: true },
};

const only = process.argv.slice(2);
const server = await createServer({ root, logLevel: 'error', server: { port: 5197, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
try {
  for (const [name, p] of Object.entries(PICTURES)) {
    if (only.length && !only.includes(name)) continue;
    const page = await browser.newPage({
      viewport: { width: p.width, height: p.height }, reducedMotion: 'reduce',
      ...(p.phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
    });
    await page.goto(server.resolvedUrls!.local[0]);
    await page.waitForSelector('body[data-ready]');
    if (p.go) {
      await page.locator('#places').click();
      await page.locator(`[data-group="${p.go[0]}"]`).click();
      await page.locator(`.list [data-go="${p.go[1]}"]`).click();
      await page.waitForSelector('body:not([data-travelling])');
    }
    await page.waitForSelector('body[data-glow="shown"]', { timeout: 60_000 });
    for (let n = 0; n < (p.zoom ?? 0); n++) await page.keyboard.press('+');
    if (p.menu) {
      await page.locator('#places').click();
      await page.locator(`[data-group="${p.menu}"]`).click();
    }
    if (p.show !== ALL) {
      await page.addStyleTag({ content: `body * { visibility: hidden !important; } :is(${p.show}), :is(${p.show}) * { visibility: visible !important; } [hidden] { display: none !important; }` });
    }
    await page.waitForTimeout(1200);
    await mkdir(dirname(join(root, p.file)), { recursive: true });
    await page.screenshot({ path: join(root, p.file), type: 'jpeg', quality: 86 });
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
