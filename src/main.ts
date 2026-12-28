import '@fontsource-variable/instrument-sans';
import './style.css';
import { accentFor } from './accent.ts';
import { decode } from './catalogue.ts';
import type { Catalogue } from './catalogue.ts';
import { SUGGESTED, canVisit, describe, homeText, search, statusText, surprise } from './explore.ts';
import type { Refusal } from './explore.ts';
import { dragView, faceDirection, frameFor, zoomView } from './observer.ts';
import type { Vec3, View } from './observer.ts';
import { SkyRenderer } from './render.ts';
import { computeSky } from './sky.ts';
import type { Sky } from './sky.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('sky');
const input = $<HTMLInputElement>('search');
const results = $('results');

const REFUSALS: Record<Refusal, string> = {
  'too-far': "is beyond the edge of the map. Past about 3,260 light-years we don't have enough measured stars to show its sky.",
  'too-uncertain': "can't be visited: its distance is too uncertain to know what surrounds it.",
  'no-distance': "can't be visited: its distance hasn't been measured well enough to place it.",
};

function fail(text: string) {
  $('failure').textContent = text;
  $('failure').hidden = false;
}

canvas.addEventListener('webglcontextlost', () => fail('The sky has stopped drawing.\nWaiting for your graphics to recover…'));
canvas.addEventListener('webglcontextrestored', () => ($('failure').hidden = true));

async function loadCatalogue(): Promise<Catalogue> {
  const get = async (file: string) => {
    const response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    return response;
  };
  const [stars, names] = await Promise.all([
    get('stars.bin').then((r) => r.arrayBuffer()),
    get('names.json').then((r) => r.json()),
  ]);
  return decode(stars, names);
}

function start(c: Catalogue, renderer: SkyRenderer) {
  let host = 0;
  let flipped = false;
  let view: View = { azimuth: 0, altitude: 21, fov: 70 };
  let sky: Sky = computeSky(c, host);
  let selected: number | null = null;

  const directionTo = (i: number): Vec3 => {
    const k = sky.index.indexOf(i);
    if (k >= 0) return [sky.dir[k * 3], sky.dir[k * 3 + 1], sky.dir[k * 3 + 2]];
    const d: Vec3 = [c.x[i] - c.x[host], c.y[i] - c.y[host], c.z[i] - c.z[host]];
    const length = Math.hypot(...d);
    return [d[0] / length, d[1] / length, d[2] / length];
  };

  const title = (i: number) => (i === 0 ? 'The Sun' : c.names[i].name);

  function placeMarker() {
    const at = selected === null ? null : renderer.project(directionTo(selected));
    $('marker').hidden = !at;
    $('details').hidden = !at;
    if (!at) return;
    $('marker').style.translate = `${at.x}px ${at.y}px`;
    placeDetails(at);
  }

  /** Puts the details beside the star, clear of the name, the dock and the honesty line. */
  function placeDetails(at: { x: number; y: number }) {
    const gap = 12;
    const panel = $('details');
    const { offsetWidth: w, offsetHeight: h } = panel;
    const right = at.x + 34 + w + gap <= innerWidth;
    const left = at.x - 34 - w >= gap;
    const x = right ? at.x + 34 : left ? at.x - 34 - w : Math.max(gap, Math.min(at.x - w / 2, innerWidth - w - gap));
    let top = gap;
    let bottom = innerHeight - gap;
    for (const id of ['truth', 'place', 'where', 'dock']) {
      const box = (document.getElementById(id) ?? document.querySelector(`.${id}`))!.getBoundingClientRect();
      if (box.right + gap <= x || box.left >= x + w + gap) continue;
      if (id === 'truth') top = Math.max(top, box.bottom + gap);
      else bottom = Math.min(bottom, box.top - gap);
    }
    // Without room at either side, go below the star, or above it.
    const beside = right || left ? at.y - 18 : at.y + 24 + h <= bottom ? at.y + 24 : at.y - 24 - h;
    const y = Math.max(top, Math.min(beside, bottom - h));
    panel.style.translate = `${x}px ${y}px`;
  }

  function look(next: View) {
    view = next;
    renderer.setView(view);
    placeMarker();
  }

  function select(i: number | null) {
    selected = i;
    if (i !== null) {
      const d = describe(c, host, i);
      const known = d.fromHere !== 'unknown';
      $('d-name').textContent = title(i);
      $('d-here').textContent = known ? `${d.fromHere} away` : 'Distance unknown';
      $('d-earth').textContent = known && i !== 0 && host !== 0 ? `${d.fromEarth} from Earth` : '';
      $('d-note').textContent = i === 0 ? homeText(c, host) : `Magnitude ${d.magnitude}`;
      $('d-source').textContent = d.source;
      const allowed = canVisit(c, i);
      $('go').hidden = allowed !== true;
      $('d-refusal').textContent = allowed === true ? '' : `This star ${REFUSALS[allowed]}`;
    }
    placeMarker();
  }

  function setHorizon(next: boolean) {
    flipped = next;
    renderer.setSky(c, sky, frameFor(host, flipped));
    placeMarker();
  }

  function visit(i: number) {
    const allowed = canVisit(c, i);
    if (allowed !== true) {
      $('message').textContent = `${title(i)} ${REFUSALS[allowed]}`;
      return;
    }
    host = i;
    sky = computeSky(c, host);
    $('message').textContent = '';
    $('place').textContent = title(i);
    $('distance').textContent = i === 0 ? 'The sky from Earth' : `${describe(c, 0, i).fromEarth} from Earth`;
    document.documentElement.style.setProperty('--star', accentFor(c.colourIndex[i]));
    const text = statusText(c, sky);
    $('status').textContent = text.status;
    $('simulated').textContent = text.simulated;
    $('more').hidden = text.notes.length === 0;
    $('notes').replaceChildren(...text.notes.map((note) => {
      const li = document.createElement('li');
      li.textContent = note;
      return li;
    }));
    select(null);
    setHorizon(false);
  }

  // Looking around. Two pointers pinch to zoom.
  const pointers = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  let isClick = false;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 0) travelled = 0;
    // Only a single finger or the main mouse button can pick a star.
    isClick = pointers.size === 0 && e.button === 0;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const before = pointers.size === 2 ? spread() : 0;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    last.x = e.clientX;
    last.y = e.clientY;
    travelled += Math.hypot(dx, dy);
    if (pointers.size === 1) look(dragView(view, dx, dy, canvas.clientHeight));
    else if (pointers.size === 2) look(zoomView(view, (before - spread()) * 4));
  });
  canvas.addEventListener('pointerup', (e) => {
    if (isClick && travelled < 5) select(renderer.pick(e.clientX, e.clientY));
  });
  canvas.addEventListener('lostpointercapture', (e) => pointers.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    look(zoomView(view, e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY));
  }, { passive: false });
  addEventListener('resize', () => requestAnimationFrame(placeMarker));
  $('more').addEventListener('toggle', placeMarker);

  addEventListener('keydown', (e) => {
    if (e.target === input || $<HTMLDialogElement>('about').open || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = canvas.clientHeight / 14;
    const moves: Record<string, () => View> = {
      ArrowLeft: () => dragView(view, step, 0, canvas.clientHeight),
      ArrowRight: () => dragView(view, -step, 0, canvas.clientHeight),
      ArrowUp: () => dragView(view, 0, step, canvas.clientHeight),
      ArrowDown: () => dragView(view, 0, -step, canvas.clientHeight),
      '+': () => zoomView(view, -150),
      '=': () => zoomView(view, -150),
      '-': () => zoomView(view, 150),
    };
    if (moves[e.key]) {
      e.preventDefault();
      look(moves[e.key]());
    } else if (e.key === 'Escape') select(null);
  });

  // Search.
  const suggested = SUGGESTED.map((name) => c.names.findIndex((n) => n.name === name)).filter((i) => i >= 0);
  let options: number[] = [];
  let active = 0;

  function highlight(next: number) {
    active = next;
    [...results.children].forEach((el, k) => el.setAttribute('aria-selected', String(k === active)));
    if (options.length) input.setAttribute('aria-activedescendant', `option-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }
  function closeResults() {
    results.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function choose(i: number) {
    input.value = '';
    closeResults();
    visit(i);
    canvas.focus({ preventScroll: true });
  }
  function showResults() {
    const typed = input.value.trim() !== '';
    options = typed ? search(c, input.value) : suggested;
    results.replaceChildren(...options.map((i, k) => {
      const option = document.createElement('div');
      option.id = `option-${k}`;
      option.setAttribute('role', 'option');
      const distance = document.createElement('small');
      distance.textContent = i === 0 ? 'home' : describe(c, 0, i).fromEarth;
      option.append(title(i), distance);
      // Before the input loses focus, which would close the list.
      option.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        choose(i);
      });
      return option;
    }));
    if (!options.length) results.textContent = 'No star found';
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(0);
  }
  input.addEventListener('input', showResults);
  input.addEventListener('focus', showResults);
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeResults();
    else if (e.key === 'Enter') {
      if (!results.hidden && options.length) choose(options[active]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.hidden) showResults();
      else if (options.length) highlight((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    }
  });

  $('surprise').addEventListener('click', () => visit(surprise(c, Math.random)));
  $('go').addEventListener('click', () => {
    if (selected !== null) visit(selected);
    canvas.focus({ preventScroll: true });
  });
  $('close').addEventListener('click', () => select(null));
  $('rotate').addEventListener('click', () => setHorizon(!flipped));
  $('about-open').addEventListener('click', () => $<HTMLDialogElement>('about').showModal());
  $('home').addEventListener('click', () => {
    if (host === 0) {
      $('message').textContent = homeText(c, host);
      return;
    }
    const faced = faceDirection(host, flipped, directionTo(0), view);
    if (faced.flipped !== flipped) setHorizon(faced.flipped);
    // On a phone, aim a little low, which leaves room for the details under the Sun.
    look(innerWidth <= 760 ? { ...faced.view, altitude: Math.max(-10, faced.view.altitude - 18) } : faced.view);
    select(0);
  });

  look(view);
  visit(0);
  $('label').hidden = false;
  for (const controls of document.querySelectorAll<HTMLElement>('.dock')) controls.inert = false;
  requestAnimationFrame(() => requestAnimationFrame(() => (document.body.dataset.ready = '')));
}

let renderer: SkyRenderer | undefined;
try {
  renderer = new SkyRenderer(canvas);
} catch {
  fail('This browser cannot draw the sky.\nIt needs WebGL, which may be turned off in your browser settings.');
}
if (renderer) {
  try {
    start(await loadCatalogue(), renderer);
  } catch (error) {
    console.error(error);
    fail(`The star catalogue could not be loaded.\n${import.meta.env.DEV
      ? 'Run "npm run data" in the project folder, then reload this page.'
      : 'Check your connection, then reload this page.'}`);
  }
}
