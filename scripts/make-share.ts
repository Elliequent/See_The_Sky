/** Takes the picture shown with links to the site. Run with: node scripts/make-share.ts [place] [group] [file] */
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
const [id = 'pleiades', group = 'clusters', file = 'public/share.jpg'] = process.argv.slice(2);

const server = await createServer({ root, logLevel: 'error', server: { port: 5197, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 627 }, reducedMotion: 'reduce' });
  await page.goto(server.resolvedUrls!.local[0]);
  await page.waitForSelector('body[data-ready]');
  await page.keyboard.press('m');
  await page.locator(`[data-group="${group}"]`).click();
  await page.locator(`.list [data-go="${id}"]`).click();
  await page.waitForSelector('body:not([data-travelling])');
  await page.waitForSelector('body[data-glow="shown"]', { timeout: 60_000 });
  // The sky and the name of the place, without the controls.
  await page.addStyleTag({ content: 'body > *:not(#sky):not(.where) { visibility: hidden !important; }' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(root, file), type: 'jpeg', quality: 88 });
} finally {
  await browser.close();
  await server.close();
}
