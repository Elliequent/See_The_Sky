import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { blocksFor, encodeBlock } from '../src/blocks.ts';
import { encode } from '../src/catalogue.ts';
import { encodeDust } from '../src/dust.ts';
import { encodeAway, encodeGlow } from '../src/away.ts';
import type { AwaySet } from '../src/away.ts';
import { MAP_HEIGHT, MAP_WIDTH } from '../src/glow.ts';
import { StarStore, unpack } from '../src/loader.ts';
import type { Vec3 } from '../src/observer.ts';
import { evenDust, makeCatalogue } from './helpers.ts';

const HOST: Vec3 = [10, 10, 10];
const paths = (p: Vec3) => blocksFor(p).map((b) => `${b.tier}/${b.key}`);
const block = () => {
  const { x, y, z, absMag, colourIndex, distError } = makeCatalogue();
  return encodeBlock({ count: 1, x, y, z, absMag, colourIndex, distError }, [0, 0, 0], Infinity);
};

/** A pretend web server that remembers what was asked of it. */
function server(index: string[], overrides: Record<string, () => Promise<Response> | Response> = {}) {
  const named = makeCatalogue({ pos: HOST, name: 'Host' });
  const bytes = (b: ArrayBuffer | Uint8Array) => new Response(b as BodyInit);
  const asked: string[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    const path = String(url).replace('data/', '');
    asked.push(path);
    if (overrides[path]) return overrides[path]();
    init?.signal?.throwIfAborted();
    if (path === 'stars.bin') return bytes(encode(named));
    if (path === 'names.bin') return bytes(gzipSync(JSON.stringify(named.names)));
    if (path === 'dust.bin') return bytes(gzipSync(new Uint8Array(encodeDust(evenDust(0)))));
    if (path === 'blocks/index.json') return Response.json(index);
    if (path.endsWith('.ids')) return bytes(new Uint8Array(BigUint64Array.of(2225621781859988736n).buffer));
    return bytes(block());
  }) as typeof fetch;
  return { asked, fetcher };
}
const quiet = () => new AbortController().signal;

test('unpack opens gzip and leaves anything else alone', async () => {
  const plain = new TextEncoder().encode('hello');
  const same = async (b: Uint8Array) => new TextDecoder().decode(await unpack(new Uint8Array(b).buffer));
  expect(await same(gzipSync(plain))).toBe('hello');
  expect(await same(plain)).toBe('hello');
});

describe('loading a place', () => {
  test('asks only for blocks that exist and matter', async () => {
    const all = paths(HOST);
    const { asked, fetcher } = server(['bright/all', all[1], all.at(-1)!, 'near/99_99_99']);
    const store = new StarStore('data/', fetcher);
    await store.start();
    const sets = await store.around(HOST, quiet());
    expect(sets.map((s) => s.id)).toEqual(['named', 'bright/all', all[1], all.at(-1)]);
    expect(asked.filter((p) => p.startsWith('blocks/') && p.endsWith('.bin')).length).toBe(3);
  });
  test('one missing block fails the whole visit, and trying again works', async () => {
    const path = paths(HOST)[1];
    let broken = true;
    const { fetcher } = server(['bright/all', path], {
      [`blocks/${path}.bin`]: () => (broken ? new Response('no', { status: 404 }) : new Response(block())),
    });
    const store = new StarStore('data/', fetcher);
    await store.start();
    await expect(store.around(HOST, quiet())).rejects.toThrow(/404/);
    broken = false;
    expect(await store.around(HOST, quiet())).toHaveLength(3);
  });
  test('a web page sent in place of a block is refused', async () => {
    const path = paths(HOST)[1];
    const { fetcher } = server(['bright/all', path], { [`blocks/${path}.bin`]: () => new Response('<!doctype html><html></html>') });
    const store = new StarStore('data/', fetcher);
    await store.start();
    await expect(store.around(HOST, quiet())).rejects.toThrow(/damaged/);
  });
  test('an abandoned visit gives nothing, even if its stars arrive', async () => {
    const path = paths(HOST)[1];
    let deliver = (_: Response) => {};
    const { fetcher } = server(['bright/all', path], { [`blocks/${path}.bin`]: () => new Promise((r) => (deliver = r)) });
    const store = new StarStore('data/', fetcher);
    await store.start();
    const leaving = new AbortController();
    const visit = store.around(HOST, leaving.signal);
    leaving.abort();
    deliver(new Response(block()));
    await expect(visit).rejects.toThrow(/abort/i);
  });
  test('coming back does not download again, but memory stays bounded', async () => {
    const places = Array.from({ length: 60 }, (_, i): Vec3 => [i * 125 + 62, 62, 62]);
    const { asked, fetcher } = server(['bright/all', ...places.map((p) => paths(p).filter((b) => b.startsWith('near'))[0])]);
    const store = new StarStore('data/', fetcher);
    await store.start();
    await store.around(places[0], quiet());
    const before = asked.length;
    await store.around(places[0], quiet());
    expect(asked.length).toBe(before);
    for (const p of places) await store.around(p, quiet());
    expect(store.blocksInMemory).toBeLessThanOrEqual(40);
  });
  test('gives an unnamed star its exact Gaia number', async () => {
    const { fetcher } = server(['bright/all']);
    const store = new StarStore('data/', fetcher);
    await store.start();
    expect(await store.idOf({ source: 'bright/all', row: 0 })).toBe('Gaia DR4 2225621781859988736');
  });
});

describe('loading the extras', () => {
  test('downloads objects once', async () => {
    const { asked, fetcher } = server([], { 'objects.json': () => Response.json({ patches: [], landmarks: [] }) });
    const store = new StarStore('data/', fetcher);
    expect(await store.objects()).toEqual({ patches: [], landmarks: [] });
    await store.objects();
    expect(asked).toEqual(['objects.json']);
  });

  test('asks again after a failed download', async () => {
    let broken = true;
    const boxes = new Uint8Array([1, 2, 3]);
    const { fetcher } = server([], { 'glow.bin': () => (broken ? new Response('no', { status: 404 }) : new Response(gzipSync(boxes))) });
    const store = new StarStore('data/', fetcher);
    await expect(store.glowFile()).rejects.toThrow('glow.bin: 404');
    broken = false;
    expect(new Uint8Array(await store.glowFile())).toEqual(boxes);
  });
});

describe('loading a place in another galaxy', () => {
  const stars = (): AwaySet => ({
    id: 'away/x', count: 1, x: Float64Array.of(5e4), y: Float64Array.of(0), z: Float64Array.of(0), absMag: Float32Array.of(1), colourIndex: Float32Array.of(0.5),
    distError: Float32Array.of(NaN), simulated: Uint8Array.of(0), ids: BigUint64Array.of(7n),
  });
  const light = () => gzipSync(new Uint8Array(encodeGlow({
    glow: new Uint16Array(3 * MAP_WIDTH * MAP_HEIGHT).fill(9),
    portrait: { dir: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1], half: 0.3, side: 2, light: new Uint16Array(12).fill(5) },
  })));
  const files = { 'away/x.bin': () => new Response(encodeAway(stars())), 'away/x.glow.bin': () => new Response(light()) };

  test('gives its stars and its glow together', async () => {
    const { asked, fetcher } = server([], files);
    const found = await new StarStore('data/', fetcher).awaySky('x', quiet());
    expect([...found.stars.ids]).toEqual([7n]);
    expect(found.glow.portrait).toMatchObject({ dir: [1, 0, 0], half: 0.3, side: 2 });
    expect(found.glow.glow[100]).toBe(9);
    expect(asked.sort()).toEqual(['away/x.bin', 'away/x.glow.bin']);
  });
  test.each(['away/x.bin', 'away/x.glow.bin'])('fails if %s is missing or cut short', async (path) => {
    const missing = server([], { ...files, [path]: () => new Response('no', { status: 404 }) });
    await expect(new StarStore('data/', missing.fetcher).awaySky('x', quiet())).rejects.toThrow('404');
    const cut = server([], { ...files, [path]: () => new Response(new Uint8Array(200)) });
    await expect(new StarStore('data/', cut.fetcher).awaySky('x', quiet())).rejects.toThrow('damaged');
  });
  test('an abandoned trip gives nothing', async () => {
    const leaving = new AbortController();
    const trip = new StarStore('data/', server([], files).fetcher).awaySky('x', leaving.signal);
    leaving.abort();
    await expect(trip).rejects.toThrow(/abort/i);
  });
});
