/** Drives the real app in Edge. Run with: npm run check */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { createServer } from 'vite';

const OUT = join(import.meta.dirname, '../test-output');
await mkdir(OUT, { recursive: true });

const server = await createServer({ root: join(import.meta.dirname, '..'), logLevel: 'error', server: { port: 5199, host: '127.0.0.1' } });
let browser: Browser | undefined;

async function open(prepare?: (page: Page) => Promise<unknown>, size = { width: 1280, height: 800 }) {
  const page = await browser!.newPage({ viewport: size });
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol.startsWith('http') && url.host !== new URL(base).host) problems.push(`outside request: ${r.url()}`);
  });
  await prepare?.(page);
  await page.goto(base);
  return { page, problems };
}
const ready = (page: Page) => page.waitForSelector('body[data-ready]', { timeout: 20_000 });

/** Number of clearly lit pixels in the middle of the sky, away from the controls. */
async function litPixels(page: Page, shot: Buffer) {
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    const { width: w, height: h } = image;
    const px = g.getImageData(w * 0.35, h * 0.05, w * 0.3, h * 0.5).data;
    let lit = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 90) lit++;
    return lit;
  }, shot.toString('base64'));
}
const snap = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });
const visit = async (page: Page, name: string) => {
  await page.getByRole('combobox').fill(name);
  await page.keyboard.press('Enter');
};
const place = (page: Page) => page.locator('#place').textContent();

async function mainFlow() {
  const { page, problems } = await open();
  await ready(page);
  const home = await snap(page, 'earth');
  assert.ok((await litPixels(page, home)) > 50, 'the sky should contain visible stars');
  await page.getByText('Simulated stars: 0%').waitFor();

  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(840, 350, { steps: 4 });
  await page.mouse.up();
  const dragged = await snap(page, 'earth-dragged');
  assert.ok(!home.equals(dragged), 'dragging should move the sky');
  assert.ok(await page.locator('#details').isHidden(), 'dragging should not select a star');

  await page.getByRole('button', { name: 'Rotate horizon' }).click();
  assert.ok(!dragged.equals(await snap(page, 'earth-rotated')), 'rotating should change the sky');

  await visit(page, 'sirius');
  assert.equal(await place(page), 'Sirius');
  await page.getByRole('button', { name: 'Face the Sun' }).click();
  await page.getByText(/The Sun is visible from here/).waitFor();
  await page.mouse.click(640, 400);
  await page.locator('#details').getByRole('heading', { name: 'Sol' }).waitFor();
  await snap(page, 'sirius-sun');

  await page.getByRole('combobox').fill('zzzzz');
  await page.getByText('No star found').waitFor();
  await page.keyboard.press('Enter');
  assert.equal(await place(page), 'Sirius', 'an unmatched search should not move you');

  await visit(page, 'Rigil Kentaurus');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const before = await snap(page, 'alpha-centauri');
  await glare(page);
  await page.keyboard.press('ArrowRight');
  assert.ok(!before.equals(await snap(page, 'alpha-centauri-right')), 'arrow keys should look around');

  await visit(page, 'Betelgeuse');
  await page.getByText(/incomplete: dim nearby stars/).waitFor();
  await page.getByRole('button', { name: 'Surprise me' }).click();
  assert.notEqual(await place(page), 'Betelgeuse');
  await page.getByRole('button', { name: 'About' }).click();
  await page.getByText(/CC BY-SA/).waitFor();
  await snap(page, 'about');
  assert.deepEqual(problems, []);
}

/** The brightest thing in any sky, Alpha Centauri B from A, must stay a point of glare. */
async function glare(page: Page) {
  const lit = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { SkyRenderer } = await load('/src/render.ts');
    const { decode } = await load('/src/catalogue.ts');
    const { computeSky } = await load('/src/sky.ts');
    const { faceDirection, frameFor } = await load('/src/observer.ts');
    const c = decode(await (await fetch('/data/stars.bin')).arrayBuffer(), await (await fetch('/data/names.json')).json());
    const find = (name: string) => c.names.findIndex((n: { name: string }) => n.name === name);
    const host = find('Rigil Kentaurus');
    const sky = computeSky(c, host);
    const k = sky.index.indexOf(find('Toliman'));
    const faced = faceDirection(host, false, [...sky.dir.slice(k * 3, k * 3 + 3)], { azimuth: 0, altitude: 0, fov: 70 });
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;top:0;left:0;width:800px;height:600px;z-index:99';
    document.body.append(canvas);
    const r = new SkyRenderer(canvas);
    r.setSky(c, sky, frameFor(host, faced.flipped));
    r.setView(faced.view);
    return new Promise<number>((done) => requestAnimationFrame(() => {
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!;
      r.gl.render(r.scene, r.camera);
      copy.drawImage(canvas, 0, 0);
      const px = copy.getImageData(canvas.width / 2 - 100, canvas.height / 2 - 100, 200, 200).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 90) n++;
      canvas.id = 'glare-test';
      done(n);
    }));
  });
  await page.locator('#glare-test').screenshot({ path: join(OUT, 'glare.png') });
  await page.evaluate(() => document.getElementById('glare-test')!.remove());
  assert.ok(lit > 150 && lit < 3000, `the companion should glare without filling the sky (${lit} lit pixels)`);
}

async function phone() {
  const { page, problems } = await open(undefined, { width: 390, height: 780 });
  await ready(page);
  await snap(page, 'phone');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  assert.deepEqual(problems, []);
}

async function missingData() {
  const { page } = await open((p) => p.route('**/stars.bin', (r) => r.abort()));
  await page.getByText('The star catalogue could not be loaded').waitFor();
}

async function noGraphics() {
  const { page } = await open((p) => p.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  }));
  await page.getByText('This browser cannot draw the sky').waitFor();
}

let base = '';
try {
  await server.listen();
  base = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const checks = { mainFlow, phone, missingData, noGraphics };
  const results = await Promise.allSettled(Object.values(checks).map((check) => check()));
  results.forEach((r, i) => {
    console.log(`${r.status === 'fulfilled' ? 'PASS' : 'FAIL'} ${Object.keys(checks)[i]}`);
    if (r.status === 'rejected') {
      console.error(r.reason);
      process.exitCode = 1;
    }
  });
} finally {
  await browser?.close();
  await server.close();
}
