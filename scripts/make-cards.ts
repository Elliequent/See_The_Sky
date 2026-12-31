/** Takes the small pictures for the Places list from the app itself. Run with: npm run cards */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
const OUT = join(root, 'public/cards');
await mkdir(OUT, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port: 5197, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });

/** A small JPEG of the sky, and how much there is to see in it. */
async function picture(page: Page) {
  const shot = await page.screenshot();
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const small = new OffscreenCanvas(320, 180);
    const g = small.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, 0, 0, 320, 180);
    const px = g.getImageData(0, 0, 320, 180).data;
    let light = 0;
    for (let i = 0; i < px.length; i += 4) light += px[i] + px[i + 1] + px[i + 2];
    const bytes = new Uint8Array(await (await small.convertToBlob({ type: 'image/jpeg', quality: 0.82 })).arrayBuffer());
    return { light, bytes: [...bytes] };
  }, shot.toString('base64'));
}

async function take(page: Page, id: string, group: string, facing: boolean) {
  await page.keyboard.press('m');
  await page.locator(`[data-group="${group}"]`).click();
  await page.locator(`.list [data-go="${id}"]`).click();
  await page.waitForSelector('body:not([data-travelling])');
  await page.waitForSelector('body[data-glow="shown"]', { timeout: 60_000 });
  const hide = await page.addStyleTag({ content: 'body > *:not(#sky) { visibility: hidden !important; } #sky { box-shadow: none !important; }' });
  // Closer to the black hole, or it would be too small to see.
  for (let n = 0; id === 'core' && n < 9; n++) await page.keyboard.press('+');
  await page.waitForTimeout(900);
  let best = await picture(page);
  // With nothing in particular to face, look round and keep the richest view.
  for (let k = 0; k < 7 && !facing; k++) {
    for (let n = 0; n < 8; n++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(60);
    const next = await picture(page);
    if (next.light > best.light) best = next;
  }
  await hide.evaluate((e) => (e as Element).remove());
  await writeFile(join(OUT, `${id}.jpg`), Uint8Array.from(best.bytes));
  return best.bytes.length;
}

try {
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, reducedMotion: 'reduce' });
    await page.goto(server.resolvedUrls!.local[0]);
    await page.waitForSelector('body[data-ready]');
    return page;
  };
  const pages = await Promise.all([open(), open(), open()]);
  const landmarks: { id: string; group: string; pos: unknown }[] = await pages[0].evaluate(async () => (await (await fetch('/data/objects.json')).json()).landmarks);
  const far: { id: string }[] = await pages[0].evaluate(async () => (await (await fetch('/data/away/index.json')).json()).places);
  // Names after the command retake only those pictures.
  const only = process.argv.slice(2);
  const queue = [{ id: 'sun', group: 'stars', pos: null }, ...landmarks, ...far.map(({ id }) => ({ id, group: 'galaxies', pos: true }))]
    .filter(({ id }) => !only.length || only.includes(id));
  const count = queue.length;
  let total = 0;
  await Promise.all(pages.map(async (page) => {
    for (let l = queue.shift(); l; l = queue.shift()) {
      const size = await take(page, l.id, l.group, l.pos !== null);
      total += size;
    }
  }));
  console.log(`${count} pictures, ${Math.round(total / 1000)} KB`);
} finally {
  await browser.close();
  await server.close();
}
