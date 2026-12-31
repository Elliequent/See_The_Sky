/** Drives the real app in Edge. Run with: npm run check */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { createServer, preview } from 'vite';

const OUT = join(import.meta.dirname, '../test-output');
await mkdir(OUT, { recursive: true });

const server = await createServer({ root: join(import.meta.dirname, '..'), logLevel: 'error', server: { port: 5199, host: '127.0.0.1' } });
let browser: Browser | undefined;

async function open(prepare?: (page: Page) => Promise<unknown>, size = { width: 1280, height: 800 }, address = base, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
  const page = await browser!.newPage({ viewport: size, reducedMotion });
  page.setDefaultTimeout(10_000);
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol.startsWith('http') && url.host !== new URL(address).host) problems.push(`outside request: ${r.url()}`);
  });
  await prepare?.(page);
  await page.goto(address);
  return { page, problems };
}
const ready = (page: Page) => page.waitForSelector('body[data-ready]:not([data-landing])', { timeout: 20_000 });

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
/** The average red, green and blue of the middle of the sky, away from the controls. */
async function averageColour(page: Page, shot: Buffer): Promise<number[]> {
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    g.drawImage(image, 0, 0);
    const px = g.getImageData(image.width * 0.3, 0, image.width * 0.4, image.height * 0.5).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += px[i + k];
    return sum.map((v) => v / (px.length / 4));
  }, shot.toString('base64'));
}
/** Waits for the glow to be worked out and to finish fading in. */
const glowing = async (page: Page) => {
  await page.waitForSelector('body[data-glow="shown"]', { timeout: 40_000 });
  await page.waitForTimeout(900);
};
const snap = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });
const arrived = (page: Page) => page.waitForSelector('body:not([data-travelling], [data-landing])', { timeout: 20_000 });
const visit = async (page: Page, name: string) => {
  await page.getByRole('combobox').fill(name);
  await page.keyboard.press('Enter');
  await arrived(page);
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
  await page.locator('#details').getByRole('heading', { name: 'The Sun' }).waitFor();
  await snap(page, 'sirius-sun');

  await page.getByRole('combobox').fill('zzzzz');
  await page.getByText('No star found').waitFor();
  await page.keyboard.press('Enter');
  assert.equal(await place(page), 'Sirius', 'an unmatched search should not move you');

  await visit(page, 'Rigil Kentaurus');
  const before = await snap(page, 'alpha-centauri');
  await glare(page);
  await page.keyboard.press('ArrowRight');
  assert.ok(!before.equals(await snap(page, 'alpha-centauri-right')), 'arrow keys should look around');

  await visit(page, 'Betelgeuse');
  await page.locator('#status').getByText(/^Measured sky/).waitFor();
  await page.getByRole('button', { name: 'Surprise me' }).click();
  await arrived(page);
  assert.notEqual(await place(page), 'Betelgeuse');
  const still = await snap(page, 'surprise');
  await page.keyboard.press('ArrowLeft');
  assert.ok(!still.equals(await snap(page, 'surprise-left')), 'arrow keys should work after pressing a button');
  await page.getByRole('button', { name: 'About' }).click();
  await page.getByText(/OpenNGC by Mattia Verga/).waitFor();
  await page.getByText(/bright nebulae and galaxies are held back/).waitFor();
  await snap(page, 'about');
  assert.deepEqual(problems, []);
}

/** The brightest thing in any sky, Alpha Centauri B from A, must stay a point of glare. */
async function glare(page: Page) {
  const lit = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { SkyRenderer } = await load('/src/render.ts');
    const { StarStore } = await load('/src/loader.ts');
    const { computeSky } = await load('/src/sky.ts');
    const { faceDirection, frameFor } = await load('/src/observer.ts');
    const store = new StarStore('/data/');
    await store.start();
    const c = store.named;
    const find = (name: string) => c.names.findIndex((n: { name: string }) => n.name === name);
    const host = find('Rigil Kentaurus');
    const sky = computeSky([c], { source: 'named', row: host }, store.dust);
    const k = sky.row.indexOf(find('Toliman'));
    const faced = faceDirection(frameFor(host), [...sky.dir.slice(k * 3, k * 3 + 3)], { azimuth: 0, altitude: 0, fov: 70 });
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;top:0;left:0;width:800px;height:600px;z-index:99';
    document.body.append(canvas);
    const r = new SkyRenderer(canvas);
    r.setSky(sky, faced.frame);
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
  await visit(page, 'Betelgeuse');
  await page.getByRole('button', { name: 'Face the Sun' }).click();
  await page.locator('#details').waitFor();
  await snap(page, 'phone-details');
  assert.deepEqual(problems, []);
}

/** The colour of the interface comes from the star, and nothing overlaps, even with long names on small screens. */
/** Small screens, with everything open at once. */
async function smallScreens() {
  const { page, problems } = await open(undefined, undefined, undefined, 'reduce');
  await ready(page);
  const apart = async (a: string, b: string, when: string) => {
    const [p, q] = [(await page.locator(a).boundingBox())!, (await page.locator(b).boundingBox())!];
    assert.ok(p.x + p.width <= q.x + 1 || q.x + q.width <= p.x + 1 || p.y + p.height <= q.y + 1 || q.y + q.height <= p.y + 1, `${a} should not cover ${b} ${when}`);
  };
  for (const size of [{ width: 740, height: 360 }, { width: 640, height: 360 }, { width: 568, height: 320 }, { width: 360, height: 640 }]) {
    const when = `at ${size.width} by ${size.height}`;
    await page.setViewportSize(size);
    await visit(page, '26 Cephei');
    await apart('.dock', '#distance', when);
    await apart('.dock', '#place', when);
    await page.getByText('What is uncertain here').click();
    await page.getByRole('button', { name: 'Face the Sun' }).click();
    await page.locator('#details').waitFor();
    await snap(page, `small-${size.width}`);
    for (const other of ['.dock', '#place', '#truth']) await apart('#details', other, when);
    const box = (await page.locator('#details').boundingBox())!;
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height, `details should fit ${when}`);
    await page.keyboard.press('Escape');
    // The longest names, with the most to say above them.
    for (const id of ['lmc-disc', 'smc-heart', 'core']) {
      if (id === 'core') {
        await page.getByRole('button', { name: 'Places', exact: true }).click();
        await showGroup(page, 'wonders');
        await page.locator('.list [data-go="core"]').click();
      } else await goFar(page, id);
      await arrived(page);
      await apart('#place', '#truth', `${id} ${when}`);
    }
  }
  assert.deepEqual(problems, []);
}

async function starlight() {
  const { page, problems } = await open();
  await ready(page);
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--star'));
  await visit(page, 'Betelgeuse');
  const orange = await accent();
  await visit(page, 'Rigel');
  assert.notEqual(orange, await accent(), 'the accent should follow the star');
  assert.ok(await page.evaluate(() => document.fonts.check('16px "Instrument Sans Variable"', 'Betelgeuse')), 'the font should load from the site');

  const parts = ['#place', '.dock', '#details', '#truth', '#marker'];
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 780 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    for (const name of ['Zubeneschamali', 'Ras Elased Australis', 'Betelgeuse']) {
      await visit(page, name);
      await page.getByRole('button', { name: 'Face the Sun' }).click();
      await page.locator('#details').waitFor();
      const where = `${name} at ${size.width}x${size.height}`;
      const boxes = await Promise.all(parts.map((p) => page.locator(p).boundingBox()));
      boxes.forEach((a, i) => {
        assert.ok(a!.x >= 0 && a!.y >= 0 && a!.x + a!.width <= size.width + 0.5 && a!.y + a!.height <= size.height + 0.5, `${parts[i]} should stay on screen: ${where}`);
        boxes.slice(i + 1).forEach((b, j) => {
          const apart = a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y;
          assert.ok(apart, `${parts[i]} and ${parts[i + 1 + j]} should not overlap: ${where}`);
        });
      });
    }
    await snap(page, `starlight-${size.width}`);
  }
  await page.getByRole('combobox').focus();
  const list = await page.locator('#results').boundingBox();
  assert.ok(list!.y >= 0, 'the whole list of stars should fit on a small screen');
  await snap(page, 'starlight-search');
  assert.deepEqual(problems, []);
}

/** Graphics can reset when a computer sleeps. The sky must come back without being touched. */
async function graphicsReset() {
  const { page } = await open();
  await ready(page);
  await glowing(page);
  const before = await litPixels(page, await snap(page, 'reset-before'));
  await page.evaluate(() => {
    const gl = (document.getElementById('sky') as HTMLCanvasElement).getContext('webgl2')!;
    Object.assign(window, { lose: gl.getExtension('WEBGL_lose_context') });
    (window as unknown as { lose: WEBGL_lose_context }).lose.loseContext();
  });
  await page.getByText('The sky has stopped drawing').waitFor();
  await page.evaluate(() => (window as unknown as { lose: WEBGL_lose_context }).lose.restoreContext());
  await page.getByText('The sky has stopped drawing').waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
  assert.equal(await litPixels(page, await snap(page, 'reset-after')), before, 'the stars and the glow should return');
}

/** Keeps hold of the app's own renderer, to ask it what is in view. */
const watch = async (page: Page) => {
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { SkyRenderer } = await load('/src/render.ts');
    const old = SkyRenderer.prototype.setView;
    SkyRenderer.prototype.setView = function (...args: unknown[]) {
      Object.assign(window, { renderer: this });
      return old.apply(this, args);
    };
  });
  await page.mouse.move(100, 100);
  await page.mouse.wheel(0, 1);
  await page.mouse.wheel(0, -1);
};
const seen = (page: Page): Promise<{ fov: number; altitude: number; hole: { x: number; y: number; radius: number } | null }> => page.evaluate(() => {
  const r = (window as unknown as { renderer: any }).renderer;
  return { fov: r.camera.fov, altitude: r.camera.rotation.x * 180 / Math.PI, hole: r.hole && { ...r.project(r.hole.dir), radius: r.pixels(r.hole.radius) } };
});

/** Beside our galaxy's black hole, the one place where nearly every star is simulated. */
async function core() {
  const open1 = (page: Page) => page.getByRole('button', { name: 'Places', exact: true }).click()
    .then(() => showGroup(page, 'wonders')).then(() => page.locator('.list [data-go="core"]').click());
  /** The average colour of a small square. */
  const spot = async (page: Page, x: number, y: number, half = 3) => {
    const shot = await page.screenshot({ clip: { x: x - half, y: y - half, width: 2 * half, height: 2 * half } });
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      g.drawImage(image, 0, 0);
      const px = g.getImageData(0, 0, image.width, image.height).data;
      return [0, 1, 2].map((k) => px.filter((_, i) => i % 4 === k).reduce((a, b) => a + b, 0) / (px.length / 4));
    }, shot.toString('base64'));
  };
  const total = (c: number[]) => c.reduce((a, b) => a + b, 0);
  const from = async (start: (page: Page) => Promise<unknown>, size = { width: 1280, height: 800 }) => {
    const { page, problems } = await open(undefined, size, undefined, 'reduce');
    await ready(page);
    await watch(page);
    await start(page);
    await open1(page);
    await arrived(page);
    await glowing(page);
    const where = `at ${size.width}`;
    assert.equal(await place(page), 'The galactic core');
    assert.match((await page.locator('#number').textContent())!, /S301/);
    assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: over 99%');
    assert.equal(await page.locator('#rest').textContent(), 'Only the brightest 40 or so close to the black hole are real.');
    assert.equal(await page.locator('#status').textContent(), 'Mostly simulated sky. The ground is imagined.');
    assert.equal(await page.locator('#d-name').textContent(), 'Beside the black hole');
    assert.ok(await page.locator('#edge').isHidden());
    const panel = (await page.locator('#details').boundingBox())!;
    assert.ok(within(panel, size), `the note should be on screen ${where}`);
    for (const other of ['#place', '.dock', '#truth']) assert.ok(!overlap(panel, (await page.locator(other).boundingBox())!), `the note should not cover ${other} ${where}`);
    await snap(page, `core-${size.width}`);
    const hole = (await seen(page)).hole!;
    assert.ok(!overlap(panel, { x: hole.x - 20, y: hole.y - 20, width: 40, height: 40 }), `the note should not cover the hole ${where}`);
    return { page, problems, hole };
  };
  const visiting = async () => {
    const { page, problems, hole } = await from(async () => {});
    // The disc is black, and the gas beside it is bright and warm.
    assert.ok(total(await spot(page, hole.x, hole.y)) < 12, 'the hole should be black');
    const gas = await spot(page, hole.x, hole.y + hole.radius * 1.2, 2);
    assert.ok(total(gas) > 200 && gas[0] > gas[2], `the gas should glow (${gas.map(Math.round)})`);
    // It all comes back after the graphics reset.
    await page.evaluate(() => {
      const gl = (document.getElementById('sky') as HTMLCanvasElement).getContext('webgl2')!;
      Object.assign(window, { lose: gl.getExtension('WEBGL_lose_context') });
      (window as unknown as { lose: WEBGL_lose_context }).lose.loseContext();
    });
    await page.getByText('The sky has stopped drawing').waitFor();
    await page.evaluate(() => (window as unknown as { lose: WEBGL_lose_context }).lose.restoreContext());
    await page.getByText('The sky has stopped drawing').waitFor({ state: 'hidden' });
    await page.waitForTimeout(600);
    assert.ok(total(await spot(page, hole.x, hole.y)) < 12 && total(await spot(page, hole.x, hole.y + hole.radius * 1.2, 2)) > 200, 'the hole should return');
    await page.locator('#close').click();
    const began = Date.now();
    await page.mouse.click(hole.x, hole.y);
    await page.locator('#d-name', { hasText: "Our galaxy's black hole" }).waitFor();
    assert.ok(Date.now() - began < 400, `a click should answer quickly (${Date.now() - began} ms)`);
    assert.match((await page.locator('#d-note').textContent())!, /radio waves/);
    assert.match((await page.locator('#d-here').textContent())!, /^1[12] times the Earth–Sun distance away$/);
    // The ring goes round the star that was clicked, however far its light is bent.
    let ringed = 0;
    for (const [x, y] of [[520, 180], [800, 150], [640, 420], [420, 250], [640, 240], [560, 90], [700, 230]]) {
      await page.keyboard.press('Escape');
      await page.mouse.click(x, y);
      if ((await page.locator('#details').isHidden()) && !(await page.locator('#marker').isVisible())) continue;
      const ring = (await page.locator('#marker').boundingBox())!;
      assert.ok(Math.hypot(ring.x + ring.width / 2 - x, ring.y + ring.height / 2 - y) < 16, `the ring should be where you clicked, ${x},${y}, not ${ring.x + ring.width / 2},${ring.y + ring.height / 2}`);
      ringed++;
    }
    assert.ok(ringed >= 4, `clicks among so many stars should find some (${ringed})`);
    assert.ok(await clickUntil(page, { x: 200, y: 150, step: 11 }, (name, source) => name === 'Simulated star' && source === 'Simulated star'), 'a simulated star should say so');
    assert.ok(await page.locator('#go').isHidden());
    // Closer than anywhere else.
    const wide = async () => {
      await page.mouse.move(640, 300);
      for (let k = 0; k < 8; k++) await page.mouse.wheel(0, -600);
      await page.waitForTimeout(200);
      return Math.round((await seen(page)).fov);
    };
    assert.ok((await wide()) < 8, 'the core allows a closer look');
    await snap(page, 'core-close');
    const near = (await seen(page)).hole!;
    assert.ok(near.x > 300 && near.x < 980 && near.y > 40 && near.y < 500 && near.radius > 100, `zooming should keep the hole in view (${JSON.stringify(near)})`);
    await visit(page, 'Sirius');
    await glowing(page);
    assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: 0%');
    assert.equal(await page.locator('#rest').isHidden(), true);
    assert.equal((await seen(page)).hole, null);
    assert.equal(Math.round((await seen(page)).fov), 70);
    assert.equal(await wide(), 20);
    await snap(page, 'core-left');
    // From here on the old line looks towards it again.
    await page.keyboard.press('m');
    await showGroup(page, 'wonders');
    await page.locator('.list [data-go="sgra"]').click();
    assert.equal(await place(page), 'Sirius');
    assert.deepEqual(problems, []);
  };
  const far = async () => {
    const { page, problems } = await from(async (p) => {
      await goFar(p, 'smc-heart');
      await arrived(p);
    }, { width: 390, height: 780 });
    await page.getByRole('button', { name: 'Face the Sun' }).click();
    assert.equal(await page.locator('#d-name').textContent(), 'The Sun');
    assert.ok((await page.locator('#marker').isVisible()) && (await page.locator('#go').isVisible()), 'facing the Sun should show where it is, and the way there');
    // Looking towards it from beside it is looking at it.
    await page.getByRole('button', { name: 'Rotate horizon' }).click();
    await page.getByRole('button', { name: 'Places', exact: true }).click();
    await showGroup(page, 'wonders');
    assert.equal(await page.locator('.list [aria-current]').getAttribute('data-go'), 'core');
    await page.locator('.list [data-go="sgra"]').click();
    assert.equal(await place(page), 'The galactic core');
    assert.equal(await page.locator('#d-name').textContent(), "Our galaxy's black hole");
    // Away again to another galaxy.
    await goFar(page, 'lmc-disc');
    await arrived(page);
    assert.match((await page.locator('#status').textContent())!, /^Partly simulated sky/);
    assert.equal((await seen(page)).hole, null);
    assert.deepEqual(problems, []);
  };
  const small = async () => assert.deepEqual((await from(async () => {}, { width: 568, height: 320 })).problems, []);
  const broken = async () => {
    const { page } = await open((p) => p.route('**/core.json', (r) => r.abort()), undefined, undefined, 'reduce');
    await ready(page);
    await watch(page);
    await open1(page);
    await page.getByText('so you are still where you were').waitFor();
    assert.equal(await place(page), 'The Sun');
    await page.unroute('**/core.json');
    await page.locator('#retry').click();
    await page.locator('#place', { hasText: 'The galactic core' }).waitFor();
    // A change of mind during the landing leaves nothing behind.
    await visit(page, 'Vega');
    assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: 0%');
    assert.equal((await seen(page)).hole, null);
  };
  await Promise.all([visiting(), far(), small(), broken()]);
}

/** Every star has a ground of its own, and you come down to it from the sky. */
async function ground() {
  /** A corner of the ground with no controls over it. */
  const corner = { x: 1030, y: 640, width: 240, height: 150 };
  const land = (page: Page) => page.screenshot({ clip: corner });
  const lands = async () => {
    const { page, problems } = await open(undefined, undefined, undefined, 'reduce');
    await ready(page);
    const at = async (name: string) => {
      await visit(page, name);
      assert.equal(await page.evaluate(() => 'landing' in document.body.dataset), false, 'with less motion asked for there is no landing');
      await glowing(page);
      return land(page);
    };
    const sirius = await at('Sirius');
    await snap(page, 'ground-sirius');
    const vega = await at('Vega');
    await snap(page, 'ground-vega');
    assert.ok((await different(page, sirius, vega, 12)) > 0.3, 'two stars should have different grounds');
    assert.ok((await different(page, sirius, await at('Sirius'), 12)) < 0.01, 'a star should have the same ground every time');
    // Rotating changes the light, but not the land: the skyline stays.
    const skyline = () => page.evaluate(() => (window as unknown as { skyline: () => string }).skyline());
    await page.evaluate(async () => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      const { SkyRenderer } = await load('/src/render.ts');
      const old = SkyRenderer.prototype.setSky;
      SkyRenderer.prototype.setSky = function (...args: unknown[]) {
        Object.assign(window, { skyline: () => this.ground.skyline.join() });
        return old.apply(this, args);
      };
    });
    await page.getByRole('button', { name: 'Rotate horizon' }).click();
    const before = await skyline();
    await page.getByRole('button', { name: 'Rotate horizon' }).click();
    assert.equal(await skyline(), before);
    await visit(page, 'Vega');
    assert.notEqual(await skyline(), before);

    // The ground returns after the graphics reset.
    await glowing(page);
    const whole = await land(page);
    await page.evaluate(() => {
      const gl = (document.getElementById('sky') as HTMLCanvasElement).getContext('webgl2')!;
      Object.assign(window, { lose: gl.getExtension('WEBGL_lose_context') });
      (window as unknown as { lose: WEBGL_lose_context }).lose.loseContext();
    });
    await page.getByText('The sky has stopped drawing').waitFor();
    await page.evaluate(() => (window as unknown as { lose: WEBGL_lose_context }).lose.restoreContext());
    await page.getByText('The sky has stopped drawing').waitFor({ state: 'hidden' });
    await page.waitForTimeout(500);
    assert.ok((await different(page, whole, await land(page), 12)) < 0.01, 'the ground should return');
    assert.deepEqual(problems, []);
  };
  const landing = async () => {
    const { page, problems } = await open();
    await ready(page);
    await watch(page);
    const usual = await seen(page);
    const sky = page.locator('#sky');
    const settled = await land(page);
    const set = async (name: string) => {
      await page.getByRole('combobox').fill(name);
      await page.keyboard.press('Enter');
      await page.waitForSelector('body[data-landing]');
    };
    await set('Sirius');
    await snap(page, 'landing');
    assert.ok(await page.locator('#details').isHidden());
    // Holding the sky stops it where it is.
    await page.mouse.move(640, 300);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => 'landing' in document.body.dataset), false, 'touching the sky should stop the landing');
    await page.waitForTimeout(150);
    const stopped = await sky.screenshot();
    await page.waitForTimeout(500);
    assert.ok((await different(page, stopped, await sky.screenshot(), 200)) < 0.002, 'it should stay where it stopped');
    await page.mouse.move(641, 301);
    await page.waitForTimeout(150);
    assert.ok((await different(page, stopped, await sky.screenshot(), 200)) < 0.02, 'dragging should carry on from there without a jump');
    await page.mouse.up();
    // The next landing comes all the way down again.
    await visit(page, 'Vega');
    const down = await seen(page);
    assert.ok(Math.abs(down.altitude - usual.altitude) < 2 && Math.abs(down.fov - usual.fov) < 1, `a stopped landing should not spoil the next (${down.altitude}, ${down.fov})`);
    // Nor does a finger still on the sky on arrival.
    await page.mouse.move(640, 300);
    await page.mouse.down();
    await page.getByRole('combobox').fill('Sirius');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#place:text("Sirius")');
    await page.mouse.move(645, 300);
    await page.mouse.up();
    assert.ok(Math.abs((await seen(page)).altitude - usual.altitude) < 2, 'a finger on the sky should not leave you looking up');
    // Another place in the middle of it: only the last one's ground is left.
    await set('Vega');
    await set('Sun');
    await arrived(page);
    await glowing(page);
    assert.ok((await different(page, settled, await land(page), 60)) < 0.02, 'home should have its own ground');
    assert.equal(await page.evaluate(() => 'landing' in document.body.dataset), false);
    // A note waits until you are down.
    await page.keyboard.press('m');
    await showGroup(page, 'nebulae');
    await page.locator('.list [data-go="orion"]').click();
    await arrived(page);
    assert.ok(await page.locator('#details').isVisible());
    assert.deepEqual(problems, []);
  };
  await Promise.all([lands(), landing()]);
}

async function slowLoad() {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { page } = await open((p) => p.route('**/stars.bin', async (r) => {
    await held;
    await r.continue();
  }));
  await page.getByText('Loading stars').waitFor();
  assert.ok(await page.locator('.dock').evaluate((e) => (e as HTMLElement).inert), 'controls should wait for the stars');
  release();
  await ready(page);
  assert.equal(await place(page), 'The Sun');
  assert.ok(!(await page.locator('.dock').evaluate((e) => (e as HTMLElement).inert)));
}

/** Right-clicks and two-finger pinches must not select a star. */
async function strayClicks() {
  const { page } = await open();
  await ready(page);
  await visit(page, 'Sirius');
  await page.getByRole('button', { name: 'Face the Sun' }).click();
  await page.getByRole('button', { name: 'Close details' }).click();
  await page.mouse.click(640, 400, { button: 'right' });
  assert.ok(await page.locator('#details').isHidden(), 'right-click should not select');
  const touch = await page.context().newCDPSession(page);
  const points = [{ x: 640, y: 400, id: 1 }, { x: 700, y: 400, id: 2 }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: points.slice(0, 1) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(await page.locator('#details').isHidden(), 'a two-finger tap should not select');
}

/** Stars arrive as places need them. A new sky appears only when it is complete. */
async function travelling() {
  // The built app, because the development one carries extra code that people never download.
  const { page, problems } = await open(undefined, undefined, hostedBase);
  let bytes = 0;
  page.on('response', async (r) => {
    const { length } = await r.body().catch(() => Buffer.alloc(0));
    bytes += length; // after the wait, so downloads that overlap are all counted
  });
  /** Every visit has to stay under 20 MB, the first of them being Earth. */
  const weigh = async (what: string) => {
    await page.waitForTimeout(500);
    console.log(`     ${what}: ${(bytes / 1e6).toFixed(1)} MB`);
    assert.ok(bytes > 1e6 && bytes < 20e6, `${what} should need under 20 MB, not ${bytes}`);
    bytes = 0;
  };
  await page.reload();
  await ready(page);
  await glowing(page);
  assert.ok(bytes < 17.7e6, `the glow and nebulae should add 2 MB at most (${bytes} in all)`);
  await weigh('opening the app');
  const started = Date.now();
  await page.getByRole('combobox').fill('Deneb');
  await page.keyboard.press('Enter');
  // The new sky is there from here on, and the landing begins.
  await page.waitForSelector('body:not([data-travelling])');
  const took = Date.now() - started;
  await arrived(page);
  assert.equal(await place(page), 'Deneb');
  console.log(`     arriving took ${took} ms`);
  assert.ok(took < 3000, `arriving took ${took} ms`);
  await weigh('visiting Deneb');

  // Click about until something without a name turns up.
  let found = false;
  for (let k = 0; k < 400 && !found; k++) {
    await page.mouse.click(300 + (k % 25) * 28, 60 + Math.floor(k / 25) * 28);
    found = (await page.locator('#d-name').textContent()) === 'Unnamed star' && await page.locator('#details').isVisible();
    if (found && await page.locator('#go').isHidden()) found = false;
  }
  assert.ok(found, 'some stars should have no name');
  await page.locator('#d-number').getByText(/^Gaia DR4 \d{10,}$/).waitFor();
  await snap(page, 'unnamed');
  await page.getByRole('button', { name: 'Go to this star' }).click();
  await arrived(page);
  assert.equal(await place(page), 'Unnamed star');
  await page.locator('#number').getByText(/^Gaia DR4 \d{10,}$/).waitFor();
  await snap(page, 'unnamed-visit');
  assert.deepEqual(problems, []);
}

/** The end of the data is marked on the horizon, in the direction away from the Sun. */
async function edge() {
  const { page, problems } = await open();
  await ready(page);
  const marker = page.locator('#edge');
  /** Looks right round the horizon and counts the views that show the marker. */
  const lookRound = async (check?: () => Promise<void>) => {
    for (let k = 0; k < 20; k++) await page.keyboard.press('ArrowDown');
    for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowUp');
    let shown = 0;
    for (let k = 0; k < 74; k++) {
      await page.keyboard.press('ArrowRight');
      if (await marker.isHidden()) continue;
      if (shown++ % 4 === 0) await check?.();
    }
    return shown;
  };
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 780 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await visit(page, '26 Cephei');
    await page.getByText('Near the edge of the map').waitFor();
    await page.getByRole('button', { name: 'Face the Sun' }).click();
    assert.ok(await marker.isHidden(), 'the edge is not towards home');
    await page.keyboard.press('Escape');
    const shown = await lookRound(async () => {
      const at = (await marker.boundingBox())!;
      assert.ok(at.x >= 0 && at.x + at.width <= size.width && at.y >= 0, `the marker should stay on screen at ${size.width}`);
      for (const other of ['#place', '.dock', '#truth']) {
        const b = (await page.locator(other).boundingBox())!;
        assert.ok(at.x + at.width <= b.x || b.x + b.width <= at.x || at.y + at.height <= b.y || b.y + b.height <= at.y, `the marker should not cover ${other} at ${size.width}`);
      }
      await snap(page, `edge-${size.width}`);
    });
    assert.ok(shown > 2 && shown < 40, `the marker belongs in one direction (${shown} of 74 views)`);
    assert.equal(await marker.textContent(), 'Edge of the map: darkness this way may be missing data, not empty space.');
  }
  await visit(page, 'Sigma Cygni');
  await page.getByText('is beyond the edge of the map').waitFor();
  assert.equal(await place(page), '26 Cephei', 'a star just past the edge cannot be visited');
  await visit(page, 'Betelgeuse');
  assert.equal(await lookRound(), 0, 'Betelgeuse is well inside the map');
  assert.deepEqual(problems, []);
}

async function changedMind() {
  const { page } = await open();
  await ready(page);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let holding = true;
  await page.route('**/blocks/**', async (r) => {
    if (holding) await held;
    await r.continue().catch(() => {});
  });
  await page.getByRole('combobox').fill('Deneb');
  await page.keyboard.press('Enter');
  await page.getByText('Travelling to Deneb').waitFor();
  assert.equal(await place(page), 'The Sun', 'the old sky stays until the new one is complete');
  await page.getByRole('button', { name: 'Face the Sun' }).click();
  assert.equal(await page.locator('#message').textContent(), 'Travelling to Deneb…', 'the trip is still what is happening');
  await snap(page, 'travelling');
  holding = false;
  await visit(page, 'Betelgeuse');
  release();
  await page.waitForTimeout(500);
  assert.equal(await place(page), 'Betelgeuse', 'the second choice wins');
}

async function brokenTrip() {
  const { page } = await open();
  await ready(page);
  await glowing(page);
  const sky = await litPixels(page, await snap(page, 'broken-before'));
  await page.route('**/blocks/**', (r) => r.abort());
  await visit(page, 'Deneb');
  await page.getByText('could not be loaded, so you are still where you were').waitFor();
  assert.equal(await place(page), 'The Sun');
  await page.waitForTimeout(600);
  assert.equal(await litPixels(page, await snap(page, 'broken-trip')), sky, 'the old sky should be untouched');
  await page.unroute('**/blocks/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await arrived(page);
  assert.equal(await place(page), 'Deneb');
  assert.ok(await page.getByRole('button', { name: 'Try again' }).isHidden());
}

/** The built site, served from a sub-folder as a web host might. */
async function hosted() {
  const { page, problems } = await open(undefined, undefined, hostedBase);
  await ready(page);
  await page.getByText('Simulated stars: 0%').waitFor();
  assert.deepEqual(problems, []);
  const { page: broken } = await open((p) => p.route('**/stars.bin', (r) => r.abort()), undefined, hostedBase);
  await broken.getByText('Check your connection').waitFor();
}

/** The glow arrives after the stars, and the screen says so. */
async function glow() {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { page, problems } = await open((p) => p.route('**/glow.bin', async (r) => {
    await held;
    await r.continue();
  }));
  await ready(page);
  await page.getByText("Measured sky. Adding the Milky Way's glow… The ground is imagined.", { exact: true }).waitFor();
  await page.waitForTimeout(300);
  const before = await averageColour(page, await snap(page, 'glow-before'));
  release();
  await glowing(page);
  await page.getByText('Measured sky, with its glow and colours turned up. The ground is imagined.', { exact: true }).waitFor();
  const after = await averageColour(page, await snap(page, 'glow-after'));
  const sum = (c: number[]) => c.reduce((a, b) => a + b);
  assert.ok(sum(after) > 1.5 * sum(before), `the sky should be clearly brighter (${before} to ${after})`);
  assert.deepEqual(problems, []);
}

/** Changing your mind quickly must never leave one place's glow over another's stars. */
async function glowOrder() {
  const visitAll = async (names: string[]) => {
    const { page, problems } = await open();
    await ready(page);
    for (const name of names) await visit(page, name);
    await glowing(page);
    assert.deepEqual(problems, []);
    return { page, shot: await page.screenshot() };
  };
  const [direct, roundabout] = await Promise.all([visitAll(['Betelgeuse']), visitAll(['Deneb', 'Sirius', 'Betelgeuse'])]);
  // Drawing the same picture twice can differ by a shade or two.
  const most = await direct.page.evaluate(async (shots) => {
    const [a, b] = await Promise.all(shots.map(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      g.drawImage(image, 0, 0);
      return g.getImageData(0, 0, image.width, image.height).data;
    }));
    return a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
  }, [direct.shot.toString('base64'), roundabout.shot.toString('base64')]);
  assert.ok(most <= 6, `the same place should look the same, whatever came before (${most} shades apart)`);
}

async function glowMissing() {
  const { page } = await open((p) => p.route('**/glow.bin', (r) => r.abort()));
  await ready(page);
  await page.getByText("Measured sky. The Milky Way's glow could not be loaded. The ground is imagined.", { exact: true }).waitFor();
  assert.ok((await litPixels(page, await snap(page, 'glow-missing'))) > 50, 'the stars should still be there');
  await page.unroute('**/glow.bin');
  await visit(page, 'Sirius');
  await glowing(page);

  const { page: other } = await open((p) => p.route('**/objects.json', (r) => r.abort()));
  await ready(other);
  await other.getByText('Nebulae and galaxies could not be loaded.').waitFor();
  await glowing(other);
  await other.unroute('**/objects.json');
  await visit(other, 'Sirius');
  await other.getByText('Nebulae and galaxies could not be loaded.').waitFor({ state: 'hidden' });
}

/** Standing beside the Orion Nebula's stars, its pink light is all around, with stars still showing through. */
async function insideNebula() {
  const { page, problems } = await open();
  await ready(page);
  await visit(page, 'Theta-2 Orionis');
  await glowing(page);
  const [r, g, b] = await averageColour(page, await snap(page, 'inside-orion'));
  assert.ok(r > 100 && r > 1.3 * g && r > b, `the sky should be pink, not ${[r, g, b].map(Math.round)}`);
  assert.ok(r < 225, 'the nebula should not drown the stars');
  assert.deepEqual(problems, []);
}

/** Andromeda is a real place in the sky, so clicking it says what it is. */
async function nebulaDetails() {
  const { page, problems } = await open();
  await ready(page);
  await glowing(page);
  // How far to turn, worked out by the app's own calculations.
  const turn = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { faceDirection, frameFor, normalise } = await load('/src/observer.ts');
    const { patches } = await (await fetch('/data/objects.json')).json();
    const { pos } = patches.find((p: { name: string }) => p.name === 'Andromeda Galaxy');
    const { frame, view } = faceDirection(frameFor(0), normalise(pos), { azimuth: 0, altitude: 21, fov: 70 });
    return { view, flipped: frame.up[0] !== frameFor(0).up[0] };
  });
  if (turn.flipped) await page.getByRole('button', { name: 'Rotate horizon' }).click();
  await page.locator('#sky').focus();
  const sideways = Math.round(turn.view.azimuth / (5 / Math.cos((21 * Math.PI) / 180)));
  for (let k = 0; k < sideways; k++) await page.keyboard.press('ArrowRight');
  const up = Math.round((turn.view.altitude - 21) / 5);
  for (let k = 0; k < Math.abs(up); k++) await page.keyboard.press(up > 0 ? 'ArrowUp' : 'ArrowDown');
  let found = false;
  for (let k = 0; k < 121 && !found; k++) {
    await page.mouse.click(580 + (k % 11) * 12, 340 + Math.floor(k / 11) * 12);
    found = (await page.locator('#d-name').textContent()) === 'Andromeda Galaxy';
  }
  await snap(page, 'andromeda');
  assert.ok(found, 'clicking Andromeda should name it');
  await page.locator('#d-here').getByText(/^2\.5 million light-years away$/).waitFor();
  await page.locator('#d-source').getByText(/OpenNGC/).waitFor();
  assert.ok(await page.locator('#go').isHidden(), 'a galaxy cannot be visited');
  const ring = (await page.locator('#marker').boundingBox())!;
  assert.ok(ring.width >= 34 && ring.width <= 800 / 3, `the ring should fit the galaxy (${ring.width} wide)`);
  assert.deepEqual(problems, []);
}

type Spot = { id: string; group: string; name: string; note: string; pos: number[] | null; star: { name: string | null } | null };
const spots = (page: Page): Promise<Spot[]> => page.evaluate(async () => (await (await fetch('/data/objects.json')).json()).landmarks);
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) => a.x + a.width > b.x + 1 && b.x + b.width > a.x + 1 && a.y + a.height > b.y + 1 && b.y + b.height > a.y + 1;
const within = (a: Box, size: { width: number; height: number }) => a.x >= 0 && a.y >= 0 && a.x + a.width <= size.width + 0.5 && a.y + a.height <= size.height + 0.5;
type Far = { id: string; galaxy: string; name: string; note: string; simulated: number };
const farPlaces = (page: Page): Promise<Far[]> => page.evaluate(async () => (await (await fetch('/data/away/index.json')).json()).places);
const goFar = async (page: Page, id: string) => {
  await page.getByRole('button', { name: 'Places', exact: true }).click();
  await showGroup(page, 'galaxies');
  await page.locator(`.list [data-go="${id}"]`).click();
};
const showGroup = (page: Page, group: string) => page.locator(`[data-group="${group}"]`).click();

/** Every landmark can be reached, and says what it is without covering anything. */
async function landmarks() {
  const tour = async (size: { width: number; height: number }, half: number) => {
    const { page, problems } = await open(undefined, size, base, 'reduce');
    await ready(page);
    // The core has a check of its own.
    const all = (await spots(page)).filter((l) => l.id !== 'core').filter((_, i) => i % 2 === half);
    for (const l of all) {
      const where = `${l.id} at ${size.width}`;
      const before = await place(page);
      await page.getByRole('button', { name: 'Places', exact: true }).click();
      await showGroup(page, l.group);
      await page.locator(`.list [data-go="${l.id}"]`).click();
      await arrived(page);
      assert.equal(await place(page), l.star ? l.star.name ?? 'Unnamed star' : before, where);
      assert.equal(await page.locator('#d-name').textContent(), l.name, where);
      assert.equal(await page.locator('#d-note').textContent(), l.note, where);
      const panel = (await page.locator('#details').boundingBox())!;
      assert.ok(within(panel, size), `the note should be on screen: ${where}`);
      for (const other of ['#place', '.dock', '#truth']) assert.ok(!overlap(panel, (await page.locator(other).boundingBox())!), `the note should not cover ${other}: ${where}`);
      const ring = await page.locator('#marker').boundingBox();
      const surrounded = l.id === 'orion' || l.id === 'namerica';
      assert.equal(ring !== null, l.pos !== null && !surrounded, `a ring only where there is something to point at: ${where}`);
      if (ring) assert.ok(within(ring, size), `the ring should be on screen: ${where}`);
      await page.waitForTimeout(450);
      await snap(page, `landmark-${l.id}-${size.width}`);
    }
    assert.deepEqual(problems, []);
  };
  await Promise.all([0, 1].flatMap((half) => [tour({ width: 1280, height: 800 }, half), tour({ width: 390, height: 780 }, half)]));
}

/** Clicks about until something with the wanted words is chosen. */
async function clickUntil(page: Page, box: { x: number; y: number; step: number }, found: (name: string, source: string) => boolean) {
  for (let k = 0; k < 150; k++) {
    await page.mouse.click(box.x + (k % 15) * box.step, box.y + Math.floor(k / 15) * box.step);
    if (await page.locator('#details').isHidden()) continue;
    if (found((await page.locator('#d-name').textContent())!, (await page.locator('#d-source').textContent())!)) return true;
  }
  return false;
}

/** Every place in another galaxy says what is real there and what isn't. */
async function otherGalaxy() {
  const tour = async (size: { width: number; height: number }, half: number) => {
    const { page, problems } = await open(undefined, size, base, 'reduce');
    await ready(page);
    for (const p of (await farPlaces(page)).filter((_, i) => i % 2 === half)) {
      const where = `${p.id} at ${size.width}`;
      await goFar(page, p.id);
      await arrived(page);
      await glowing(page);
      const percent = Math.ceil(100 * p.simulated - 1e-9);
      assert.ok(percent <= 50, where);
      assert.equal(await page.locator('#simulated').textContent(), `Simulated stars: ${percent}%`, where);
      assert.equal(await page.locator('#rest').textContent(), `The other ${100 - percent}% are real, at estimated depths.`, where);
      assert.equal(await page.locator('#status').textContent(), 'Partly simulated sky, with its glow and colours turned up. The ground is imagined.', where);
      assert.equal(await page.locator('#d-name').textContent(), p.name, where);
      assert.equal(await page.locator('#d-note').textContent(), `${p.note} The stars are placed at estimated depths, so their patterns are not the true ones.`, where);
      assert.ok(await page.locator('#edge').isHidden(), `the edge of our map is not here: ${where}`);
      const panel = (await page.locator('#details').boundingBox())!;
      assert.ok(within(panel, size), `the note should be on screen: ${where}`);
      for (const other of ['#place', '.dock', '#truth']) assert.ok(!overlap(panel, (await page.locator(other).boundingBox())!), `the note should not cover ${other}: ${where}`);
      await snap(page, `away-${p.id}-${size.width}`);
    }
    assert.deepEqual(problems, []);
  };
  const clicks = async () => {
    const { page, problems } = await open();
    await ready(page);
    await goFar(page, 'lmc-bar');
    await arrived(page);
    await glowing(page);
    const area = { x: 420, y: 100, step: 24 };
    assert.ok(await clickUntil(page, area, (name, source) => name === 'Unnamed star' && source === 'Real star, estimated depth'), 'a real star should say so');
    assert.match((await page.locator('#d-number').textContent())!, /^Gaia DR4 \d+$/);
    assert.ok(await page.locator('#go').isHidden(), 'only the listed places can be visited');
    assert.equal(await page.locator('#d-refusal').textContent(), '', 'nothing about the edge of our map');
    assert.ok(await clickUntil(page, area, (name, source) => name === 'Simulated star' && source === 'Simulated star'), 'a simulated star should say so');
    assert.equal(await page.locator('#d-number').textContent(), '');
    // From the quiet disc, the Milky Way is in the middle of the view on arrival.
    await goFar(page, 'lmc-disc');
    await arrived(page);
    await glowing(page);
    assert.ok(await clickUntil(page, { x: 560, y: 350, step: 11 }, (name) => name === 'The Milky Way'), 'our own galaxy should say what it is');
    assert.match((await page.locator('#d-source').textContent())!, /published model/);
    // The black hole is only on show from our own galaxy, so this goes home first.
    await page.getByRole('button', { name: 'Places', exact: true }).click();
    await showGroup(page, 'wonders');
    await page.locator('.list [data-go="sgra"]').click();
    await arrived(page);
    assert.equal(await place(page), 'The Sun');
    assert.equal(await page.locator('#d-name').textContent(), "Our galaxy's black hole");
    assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: 0%');
    assert.ok(await page.locator('#marker').isVisible());
    assert.deepEqual(problems, []);
  };
  await Promise.all([clicks(), ...[0, 1].flatMap((half) => [tour({ width: 1280, height: 800 }, half), tour({ width: 390, height: 780 }, half)])]);
}

/** Nothing of another galaxy is left behind on leaving it. */
async function awayAndBack() {
  const { page, problems } = await open();
  await ready(page);
  await glowing(page);
  const home = await page.locator('#sky').screenshot();
  await goFar(page, 'lmc-tarantula');
  await arrived(page);
  assert.ok(!home.equals(await page.locator('#sky').screenshot()));
  await visit(page, 'Sun');
  await glowing(page);
  assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: 0%');
  assert.ok(await page.locator('#rest').isHidden());
  assert.match((await page.locator('#status').textContent())!, /^Measured sky/);
  // A change of mind on the way: the last choice wins, and brings its own glow.
  await goFar(page, 'smc-heart');
  await visit(page, 'Sirius');
  await glowing(page);
  await page.waitForTimeout(1500);
  assert.equal(await place(page), 'Sirius');
  assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: 0%');
  // Both face the Sun, so that both look the same way.
  const facing = async (p: Page) => {
    await p.getByRole('button', { name: 'Face the Sun' }).click();
    await p.waitForTimeout(500);
    return p.locator('#sky').screenshot();
  };
  const mixed = await facing(page);
  const { page: plain } = await open();
  await ready(plain);
  await visit(plain, 'Sirius');
  await glowing(plain);
  assert.ok((await different(plain, mixed, await facing(plain))) < 0.002, 'the sky of Sirius should be the same however you got there');
  // Setting off while a glow is still being worked out.
  await visit(page, 'Vega');
  await goFar(page, 'lmc-disc');
  await arrived(page);
  await page.waitForTimeout(6000);
  assert.match((await page.locator('#status').textContent())!, /^Partly simulated sky/);
  assert.deepEqual(problems, []);
}

/** The share of pixels that clearly differ between two pictures. */
async function different(page: Page, a: Buffer, b: Buffer, by = 60): Promise<number> {
  return page.evaluate(async ({ both, by }) => {
    const [x, y] = await Promise.all(both.map(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      g.drawImage(image, 0, 0);
      return g.getImageData(0, 0, image.width, image.height).data;
    }));
    let n = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > by) n++;
    return n / (x.length / 4);
  }, { both: [a, b].map((s) => s.toString('base64')), by });
}

/** A place that can't be loaded whole leaves you where you were. */
async function awayBroken() {
  await Promise.all(['smc-heart.bin', 'smc-heart.glow.bin'].flatMap((file) => (['missing', 'cut'] as const).map(async (how) => {
    const { page } = await open((p) => p.route(`**/away/${file}`, (r) => (how === 'missing' ? r.abort() : r.fulfill({ body: Buffer.alloc(300) }))));
    await ready(page);
    await goFar(page, 'smc-heart');
    await page.getByText('so you are still where you were').waitFor();
    assert.equal(await place(page), 'The Sun');
    assert.equal(await page.locator('#simulated').textContent(), 'Simulated stars: 0%');
    await page.unroute(`**/away/${file}`);
    await page.locator('#retry').click();
    await arrived(page);
    await page.locator('#place', { hasText: 'Small Magellanic Cloud' }).waitFor();
  })));
  const { page } = await open((p) => p.route('**/away/index.json', (r) => r.abort()));
  await ready(page);
  await page.keyboard.press('m');
  await page.locator('.list button', { hasText: 'Hyades' }).waitFor();
  await showGroup(page, 'galaxies');
  await page.getByText('The list of other galaxies could not be loaded.', { exact: true }).waitFor();
  await page.unroute('**/away/index.json');
  await page.locator('#menu').getByRole('button', { name: 'Try again' }).click();
  await page.locator('.list button', { hasText: 'In its heart' }).waitFor();
}

/** In another galaxy the corner has more to say, and the menu still keeps clear of it. */
async function awayMenu() {
  await Promise.all([[1280, 800], [390, 780], [360, 640], [740, 360], [568, 320]].map(async ([width, height]) => {
    const { page, problems } = await open(undefined, { width, height });
    await ready(page);
    await goFar(page, 'lmc-bar');
    await arrived(page);
    await page.getByRole('button', { name: 'Places', exact: true }).click();
    const groups = (await page.locator('.groups').boundingBox())!;
    assert.ok(await page.locator('#simulated').isVisible(), `the share is always shown at ${width}`);
    for (const line of ['#simulated', '#rest', '#status']) {
      if (!(await page.locator(line).isVisible())) continue;
      assert.ok(!overlap(groups, (await page.locator(line).boundingBox())!), `${line} should not run under the groups at ${width}`);
    }
    assert.deepEqual(problems, []);
  }));
}

/** The star map: nothing overlaps, and the keyboard is enough. */
async function places() {
  const layout = async (size: { width: number; height: number }) => {
    const { page, problems } = await open(undefined, size, base, 'reduce');
    await ready(page);
    const all = await spots(page);
    // Somewhere that is not on the list, so that it needs a pin of its own.
    await visit(page, 'Alnitak');
    const bar = (await page.locator('.dock').boundingBox())!;
    for (const b of await page.locator('.dock button, .find').all()) {
      const box = (await b.boundingBox())!;
      assert.ok(box.x >= bar.x && box.x + box.width <= bar.x + bar.width, `the dock should hold its buttons at ${size.width}`);
    }
    await page.getByRole('button', { name: 'Places', exact: true }).click();
    const far = await farPlaces(page);
    for (const group of ['clusters', 'nebulae', 'stars', 'wonders', 'galaxies']) {
      const when = `${group} at ${size.width} by ${size.height}`;
      await showGroup(page, group);
      const names: { id: string; name: string; pin?: string }[] = group === 'galaxies' ? far.map((p) => ({ ...p, pin: p.galaxy })) : all.filter((l) => l.group === group);
      const groups = (await page.locator('.groups').boundingBox())!;
      const last = (await page.locator('.groups button').last().boundingBox())!;
      assert.ok(last.x + last.width <= groups.x + groups.width + 0.5, `the groups should fit: ${when}`);
      for (const l of names) {
        const line = page.locator(`.list [data-go="${l.id}"]`);
        await line.hover();
        // Pointing at a line must not push it out of the list.
        const list = (await page.locator('.list').boundingBox())!;
        const title = (await line.locator('b').boundingBox())!;
        assert.ok(within(title, size) && title.y >= list.y && title.y + title.height <= list.y + list.height, `${l.id} should be on screen: ${when}`);
        if (size.width > 1000 && l !== names[0]) continue;
        const pin = await page.locator(`.pin[data-go="${l.pin ?? l.id}"] span`).boundingBox();
        assert.ok(pin && within(pin, size), `the name ${l.id} should show on the map: ${when}`);
      }
      const labels = page.locator('.pin span:visible, .toward, #simulated, .groups button');
      const boxes = await labels.evaluateAll((es) => es.map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return { x, y, width, height, text: e.textContent! };
      }));
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(!overlap(a, b), `"${a.text}" and "${b.text}" overlap: ${when}`)));
      const named = group === 'galaxies' ? ['The Milky Way', 'Large Magellanic Cloud', 'Small Magellanic Cloud', 'Triangulum Galaxy', 'Andromeda Galaxy'] : names.map((l) => l.name);
      if (size.width > 1000) for (const name of named) assert.ok(boxes.some((b) => b.text === name), `${name} should be named on the map`);
      if (group !== 'galaxies') assert.ok(boxes.some((b) => b.text === 'You are here'), `you should be on the map: ${when}`);
      await snap(page, `places-${group}-${size.width}`);
    }
    const [list, dock] = [(await page.locator('.list').boundingBox())!, (await page.locator('.dock').boundingBox())!];
    assert.ok(list.height > 90 && !overlap(list, dock), `the list should be usable at ${size.width}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('menu')!.scrollWidth <= innerWidth), 'no sideways scrolling');
    assert.deepEqual(problems, []);
  };
  const keyboard = async () => {
    const cards: string[] = [];
    const { page, problems } = await open(async (p) => p.on('request', (r) => r.url().includes('/cards/') && cards.push(r.url())));
    await ready(page);
    const menu = page.locator('#menu');
    await page.getByRole('combobox').fill('');
    await page.keyboard.press('m');
    assert.equal(await page.getByRole('combobox').inputValue(), 'm', 'm should be typed while searching');
    assert.ok(await menu.isHidden());
    await page.getByRole('combobox').fill('');
    await page.locator('#sky').focus();
    await page.keyboard.press('Control+m');
    assert.ok(await menu.isHidden(), 'M with Ctrl belongs to the browser');
    await page.getByRole('button', { name: 'About' }).click();
    await page.keyboard.press('m');
    assert.ok(await menu.isHidden(), 'M should wait until About is closed');
    await page.keyboard.press('Escape');

    const focused = () => page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent);
    assert.deepEqual(cards, [], 'pictures should wait until the menu opens');
    const picture = page.waitForResponse((r) => r.url().endsWith('/cards/sun.jpg'));
    await page.keyboard.press('m');
    assert.ok((await picture).ok());
    assert.equal(await focused(), 'Clusters');
    await page.keyboard.press('Escape');
    assert.ok(await menu.isHidden());
    assert.equal(await focused(), 'places');
    await page.keyboard.press('m');
    await page.keyboard.press('m');
    assert.ok(await menu.isHidden(), 'M should close it too');
    await page.keyboard.press('m');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(await focused(), 'Nebulae');
    for (let k = 0; k < 2; k++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await arrived(page);
    assert.equal(await page.locator('#d-name').textContent(), 'Taurus dark clouds');
    assert.equal(await focused(), 'sky');
    await page.keyboard.press('m');
    assert.equal(await focused(), 'Nebulae', 'it should open where you are');
    await page.getByRole('button', { name: 'Face the Sun' }).click();
    assert.ok(await menu.isHidden(), 'using the sky should bring it back');
    await page.keyboard.press('m');
    await page.locator('.list button', { hasText: 'The Sun' }).click();
    await arrived(page);
    assert.equal(await place(page), 'The Sun');
    assert.deepEqual(problems, []);
  };
  const broken = async () => {
    const { page } = await open((p) => p.route('**/objects.json', (r) => r.abort()));
    await ready(page);
    await page.keyboard.press('m');
    await page.getByText('The list of places could not be loaded.', { exact: true }).waitFor();
    await page.unroute('**/objects.json');
    await page.locator('#menu').getByRole('button', { name: 'Try again' }).click();
    await page.locator('.list button', { hasText: 'Hyades' }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement!.textContent), 'Clusters', 'the keyboard should not lose its place');
  };
  /** Opening the map during a trip: on arrival it must know where you are. */
  const early = async () => {
    const { page } = await open();
    await ready(page);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/blocks/**', async (r) => {
      await held;
      await r.continue();
    });
    await page.keyboard.press('m');
    await page.locator('.list button', { hasText: 'Pleiades' }).click();
    await page.keyboard.press('m');
    await page.locator('.list button[aria-current]', { hasText: 'The Sun' }).waitFor();
    release();
    await arrived(page);
    await page.locator('.list button[aria-current]', { hasText: 'Pleiades' }).waitFor({ timeout: 3000 });
    // Esc closes the search list first, then the map.
    await page.getByRole('combobox').click();
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#menu').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#menu').isHidden(), 'Esc should close the map from the search box too');
  };
  /** A finger's first tap on a pin says what it is, and its second goes there, even where two pins overlap. */
  const fingers = async () => {
    const context = await browser!.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(base);
    await ready(page);
    const far = await farPlaces(page);
    for (const [id, name] of [['m31', 'Andromeda Galaxy'], ['smc', 'Small Magellanic Cloud'], ['lmc', 'Large Magellanic Cloud']]) {
      await page.getByRole('button', { name: 'Places', exact: true }).tap();
      await page.locator('[data-group="galaxies"]').tap();
      const pin = (await page.locator(`.pin[data-go="${id}"]`).boundingBox())!;
      const tap = () => page.touchscreen.tap(pin.x + pin.width / 2, pin.y + pin.height / 2);
      if (!(await page.locator(`.pin[data-go="${id}"].lit`).count())) await tap();
      assert.equal(await page.locator('.list .lit').getAttribute('data-go'), far.find((p) => p.galaxy === id)!.id, `the first tap should light ${name}`);
      assert.ok(await page.locator('#menu').isVisible(), 'the first tap should not leave');
      await tap();
      await page.locator('#menu').waitFor({ state: 'hidden', timeout: 3000 });
      await arrived(page);
      assert.equal(await place(page), name);
    }
    await context.close();
  };
  await Promise.all([keyboard(), broken(), early(), fingers(), ...[[1280, 800], [390, 780], [360, 640], [740, 360], [568, 320]].map(([width, height]) => layout({ width, height }))]);
}

/** On a computer four times slower, the sky can still be moved while the glow is being worked out. */
async function slowComputer() {
  const { page } = await open(undefined, undefined, undefined, 'reduce');
  await ready(page);
  await glowing(page);
  const tools = await page.context().newCDPSession(page);
  await tools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await visit(page, 'Betelgeuse');
  const before = await page.locator('#sky').screenshot();
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(840, 340, { steps: 3 });
  await page.mouse.up();
  const after = await page.locator('#sky').screenshot();
  assert.equal(await page.evaluate(() => document.body.dataset.glow), 'working', 'this should be tried before the glow is ready');
  assert.ok(!before.equals(after), 'dragging should move the sky meanwhile');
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
let hostedBase = '';
const root = join(import.meta.dirname, '..');
const site = { root, logLevel: 'error' as const, build: { outDir: join(OUT, 'site') } };
let hostedSite: Awaited<ReturnType<typeof preview>> | undefined;
try {
  await server.listen();
  base = server.resolvedUrls!.local[0];
  // Built separately: the dev server marks this process as development.
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site.build.outDir, '--emptyOutDir'], {
    cwd: root, stdio: 'pipe', env: { ...process.env, NODE_ENV: 'production' },
  });
  hostedSite = await preview({ ...site, base: '/See_The_Sky/', preview: { port: 5198, host: '127.0.0.1' } });
  hostedBase = hostedSite.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const checks = { mainFlow, starlight, phone, smallScreens, graphicsReset, ground, core, slowLoad, strayClicks, travelling, edge, changedMind, brokenTrip, glow, glowOrder, glowMissing, insideNebula, nebulaDetails, landmarks, places, otherGalaxy, awayAndBack, awayBroken, awayMenu, slowComputer, hosted, missingData, noGraphics };
  // Names after the command run only those checks.
  const only = process.argv.slice(2);
  const chosen = Object.entries(checks).filter(([name]) => !only.length || only.includes(name));
  assert.ok(chosen.length, 'no check has that name');
  const results = await Promise.allSettled(chosen.map(([, check]) => check()));
  results.forEach((r, i) => {
    console.log(`${r.status === 'fulfilled' ? 'PASS' : 'FAIL'} ${chosen[i][0]}`);
    if (r.status === 'rejected') {
      console.error(r.reason instanceof Error ? r.reason.message : r.reason);
      process.exitCode = 1;
    }
  });
} finally {
  await browser?.close();
  await hostedSite?.close();
  await server.close();
}
