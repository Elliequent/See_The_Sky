import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { blocksFor, encodeBlock } from '../src/blocks.ts';
import { encode } from '../src/catalogue.ts';
import { encodeDust } from '../src/dust.ts';
import { encodeBoxes, fillBoxes } from '../src/glow.ts';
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
    const boxes = new Uint8Array(encodeBoxes(fillBoxes([])));
    const { fetcher } = server([], { 'glow.bin': () => (broken ? new Response('no', { status: 404 }) : new Response(gzipSync(boxes))) });
    const store = new StarStore('data/', fetcher);
    await expect(store.boxes()).rejects.toThrow('glow.bin: 404');
    broken = false;
    expect((await store.boxes()).count).toBe(0);
  });
});
