import '@fontsource-variable/instrument-sans';
import './style.css';
import { accentFor } from './accent.ts';
import type { Away, AwayGlow, AwaySet, FarPlace } from './away.ts';
import type { StarSet } from './catalogue.ts';
import {
  SUGGESTED, canVisit, describe, describePatch, distanceFromEarth, distanceTo, edgeFrom, homeText, isCore, search, seedOf, starAt, statusText, surprise, titleOf,
} from './explore.ts';
import type { GlowState, Refusal, Star } from './explore.ts';
import { CORE, coreGlow, coreSky, coreStars, holeFrom, holeRadius, shownMag } from './core-sky.ts';
import { GlowMaker } from './glow-maker.ts';
import { StarStore } from './loader.ts';
import { MILKY_WAY_PATCH, SURROUNDS, lookOf, patchesFrom } from './objects.ts';
import type { Landmark, Objects, Patch } from './objects.ts';
import { CLOSEST, dragView, faceDirection, frameFor, landingView, normalise, opposite, raise, toHorizon, zoomView } from './observer.ts';
import type { Frame, Vec3, View } from './observer.ts';
import { createPlaces } from './places.ts';
import { SkyRenderer } from './render.ts';
import { computeSky, isSun } from './sky.ts';
import type { Sky } from './sky.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('sky');
const input = $<HTMLInputElement>('search');
const results = $('results');

/** Why a star can't be visited. In another galaxy only the listed places can, so there is nothing to explain. */
const REFUSALS: Record<Exclude<Refusal, 'other-galaxy'>, string> = {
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

/** Hills stand up to 5 degrees high. Whatever you are turned to is at least this high. */
const CLEAR = 6.5;
/** How long coming down to a place takes, in milliseconds. */
const LANDING = 2600;
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** The black hole stands this high on arrival, so that the ground shows with it, and closer up than elsewhere. */
const HOLE_HEIGHT = 24;
const AT_HOLE = { altitude: 13, fov: 34 };
/** The closest zoom beside the black hole. */
const HOLE_CLOSEST = 5;
/** Eyes at the core are used to a bright sky, so its stars look fainter than they would in the dark. */
const CORE_EYES = { shown: shownMag, dimmed: 5.6 };
/** The simulated stars at the core are always these. */
const CORE_SEED = 301;
/** The usual zoom. */
const FOV = 70;

/** What the details panel is about. */
interface Selection {
  /** Where it is in the sky, or null for a note about the whole sky. */
  dir: Vec3 | null;
  /** Its half-size in radians, for the ring round it. */
  size: number;
  /** Where "Go to this star" leads. */
  star: Star | null;
  /** True for the black hole, which stands out without a ring. */
  bare?: boolean;
}

function start(store: StarStore, renderer: SkyRenderer, homeSky: StarSet[]) {
  const { named: c, dust } = store;
  const sun = starAt(c, 0);
  let host = sun;
  /** The galaxy you are in, if it isn't ours. */
  let galaxy: { id: string; name: string } | null = null;
  let frame = frameFor(seedOf(sun));
  /** The black hole, if you are beside it: which way, and how many Earth-Sun distances off. */
  let hole: { dir: Vec3; away: number } | null = null;
  let view: View = { azimuth: 0, altitude: 21, fov: FOV };
  let sky: Sky = computeSky(homeSky, host, dust);
  let selected: Selection | null = null;
  let trip = new AbortController();
  let retry = () => {};
  const maker = new GlowMaker(store);
  let glow: GlowState = 'working';
  let objects: Objects | null = null;
  let objectsFailed = false;
  let away: Away | null = null;
  let awayFailed = false;
  /** The ones in this sky, in the order they were drawn. */
  let patches: Patch[] = [];

  /** For a star without a distance the position is already a direction, and it is only ever seen from the Sun. */
  const directionTo = (s: { pos: Vec3 }): Vec3 => {
    return normalise([s.pos[0] - host.pos[0], s.pos[1] - host.pos[1], s.pos[2] - host.pos[2]]);
  };

  /** Marks where the data runs out, on the horizon but clear of the place name and the honesty line. */
  function placeEdge() {
    const outward = edgeFrom(host);
    const at = outward && renderer.projectBearing(outward);
    const mark = $('edge');
    mark.hidden = !at;
    if (!at) return;
    const gap = 12;
    const { offsetWidth: w, offsetHeight: h } = mark;
    const x = Math.max(gap, Math.min(at.x - w / 2, innerWidth - w - gap));
    const clear = (id: string) => {
      const box = $(id).getBoundingClientRect();
      return box.right + gap <= x || box.left >= x + w + gap ? null : box;
    };
    const y = Math.min(at.y, clear('place')?.top ?? Infinity) - h - gap;
    const details = $('details').hidden ? null : clear('details');
    mark.hidden = y < (clear('truth')?.bottom ?? 0) + gap || (details !== null && details.top < y + h && details.bottom > y);
    mark.style.translate = `${x}px ${y}px`;
  }

  function placeMarker() {
    const at = selected === null ? null : selected.dir ? renderer.project(selected.dir) : { x: innerWidth / 2, y: innerHeight * 0.25 };
    const ringed = selected !== null && selected.dir !== null && !selected.bare && selected.size < SURROUNDS;
    $('marker').hidden = !at || !ringed;
    // The note waits until you are down, or it would slide across the screen.
    const landing = 'landing' in document.body.dataset;
    $('details').hidden = !at || landing;
    if (landing) $('marker').hidden = true;
    if (at) {
      const radius = ringed ? Math.max(17, Math.min(renderer.pixels(selected!.size) + 6, Math.min(innerWidth, innerHeight) / 6)) : 0;
      $('marker').style.setProperty('--size', `${2 * radius}px`);
      $('marker').style.translate = `${at.x}px ${at.y}px`;
      // Beside the glowing gas, not over it.
      placeDetails(at, selected!.bare ? Math.min(3 * renderer.pixels(selected!.size), innerHeight / 4) : radius);
    }
    placeEdge();
  }

  /** On a phone there is no room for the notes and a star's details together. */
  const small = matchMedia('(max-width: 760px), (max-height: 520px)');
  /** A phone held sideways keeps its right side for details. The same sizes are in style.css. */
  const sideways = matchMedia('(max-height: 520px) and (min-width: 521px) and (max-width: 960px)');

  /** Puts the details beside the star, clear of the name, the dock and the honesty line. */
  function placeDetails(at: { x: number; y: number }, radius: number) {
    const gap = 12;
    const beyond = radius + 17;
    const panel = $('details');
    const { offsetWidth: w, offsetHeight: h } = panel;
    const right = at.x + beyond + w + gap <= innerWidth;
    const left = at.x - beyond - w >= gap;
    const x = sideways.matches ? innerWidth - w - gap : radius === 0 ? Math.max(gap, Math.min(at.x - w / 2, innerWidth - w - gap)) : right ? at.x + beyond : left ? at.x - beyond - w : Math.max(gap, Math.min(at.x - w / 2, innerWidth - w - gap));
    let top = gap;
    let bottom = innerHeight - gap;
    for (const id of ['truth', 'place', 'where', 'dock']) {
      const box = (document.getElementById(id) ?? document.querySelector(`.${id}`))!.getBoundingClientRect();
      if (box.right + gap <= x || box.left >= x + w + gap) continue;
      if (id === 'truth') top = Math.max(top, box.bottom + gap);
      else bottom = Math.min(bottom, box.top - gap);
    }
    // Without room at either side, go below the star, or above it.
    const beside = right || left ? at.y - 18 : at.y + radius + 7 + h <= bottom ? at.y + radius + 7 : at.y - radius - 7 - h;
    const y = Math.max(top, Math.min(beside, bottom - h));
    panel.style.translate = `${x}px ${y}px`;
  }

  function look(next: View) {
    missed = aim ?? missed;
    stopLanding();
    turn(next);
  }

  let landing = 0;
  /** Where the landing will end, while there is one. */
  let aim: View | null = null;
  /** Where a landing that was stopped would have ended. The next one ends as low and as close, not where this one was stopped. */
  let missed: View | null = null;
  /** Stays wherever the landing had got to. */
  function stopLanding() {
    cancelAnimationFrame(landing);
    aim = null;
    delete document.body.dataset.landing;
  }

  /** Comes down out of the sky to the present view. */
  function land() {
    stopLanding();
    // A finger on the sky would stop it at once, high up.
    if (still.matches || pointers.size > 0) return;
    const to = (aim = view);
    let last = 0;
    let gone = 0;
    document.body.dataset.landing = '';
    const step = (now: number) => {
      // A slow picture makes the landing longer rather than making it jump.
      if (last) gone += Math.min(100, now - last);
      last = now;
      const t = Math.min(1, gone / LANDING);
      if (t === 1) stopLanding();
      else landing = requestAnimationFrame(step);
      turn(landingView(to, t));
    };
    turn(landingView(to, 0));
    landing = requestAnimationFrame(step);
  }

  function turn(next: View) {
    view = next;
    renderer.setView(view);
    placeMarker();
  }

  /** Fills in a star's Gaia number once it arrives, if the screen still shows that star. */
  function showNumber(s: Star, element: HTMLElement, stillShown: () => boolean) {
    element.textContent = '';
    if (s.name !== null) return;
    if (s.away) {
      element.textContent = s.away.number;
      return;
    }
    store.idOf(s).then(
      (id) => stillShown() && ((element.textContent = id), placeMarker()),
      () => stillShown() && ((element.textContent = 'Its Gaia number could not be loaded.'), placeMarker()),
    );
  }

  /** Opens the details panel, or closes it. */
  function show(next: Selection | null, text: { name: string; here?: string; earth?: string; note?: string; source?: string } = { name: '' }) {
    selected = next;
    if (next) {
      if (small.matches) $<HTMLDetailsElement>('more').open = false;
      $('d-name').textContent = text.name;
      $('d-number').textContent = '';
      $('d-here').textContent = text.here ?? '';
      $('d-earth').textContent = text.earth ?? '';
      $('d-note').textContent = text.note ?? '';
      $('d-source').textContent = text.source ?? '';
      $('go').hidden = true;
      $('d-refusal').textContent = '';
    }
    placeMarker();
  }

  function selectPatch(p: Patch) {
    const d = describePatch(host, p);
    show({ dir: directionTo(p), size: lookOf(p, host.pos, dust).long, star: null },
      { name: p.name, here: `${d.fromHere} away`, earth: isSun(host) ? '' : `${d.fromEarth} from Earth`, note: `${d.what}.`, source: d.source });
  }

  /** Turns to a direction, moving the horizon if the ground hides it. */
  function face(dir: Vec3) {
    const faced = faceDirection(frame, dir, aim ?? view, CLEAR);
    if (faced.frame !== frame) setHorizon(faced.frame);
    // On a phone, aim a little low, which leaves room for the details under it.
    look(innerWidth <= 760 ? { ...faced.view, altitude: Math.max(-10, faced.view.altitude - Math.min(18, 0.26 * faced.view.fov)) } : faced.view);
  }

  /** Points out what this place is known for, or says why there is nothing to point at. */
  function showLandmark(l: Landmark) {
    if (!l.pos) {
      face(directionTo(sun));
      show({ dir: null, size: 0, star: null }, { name: l.name, note: l.note });
      return;
    }
    const dir = directionTo({ pos: l.pos });
    const patch = objects?.patches.find((p) => p.id === l.patch);
    const size = patch ? lookOf(patch, host.pos, dust).long : 0;
    face(dir);
    show({ dir, size, star: null }, {
      name: l.name,
      here: l.id === 'edge' || size > SURROUNDS ? '' : `${distanceTo(host, { pos: l.pos })} away`,
      note: l.note, source: l.id === 'edge' ? '' : l.source,
    });
  }

  /** Turns to the black hole you are beside. */
  function faceHole() {
    const at = toHorizon(frame, hole!.dir);
    if (at.altitude < HOLE_HEIGHT - 1) setHorizon(raise(frame, hole!.dir, HOLE_HEIGHT - at.altitude));
    look({ ...AT_HOLE, altitude: toHorizon(frame, hole!.dir).altitude - HOLE_HEIGHT + AT_HOLE.altitude, azimuth: toHorizon(frame, hole!.dir).azimuth });
  }

  function selectHole() {
    show({ dir: hole!.dir, size: holeRadius(hole!.away), star: null, bare: true }, {
      name: "Our galaxy's black hole",
      here: `${Math.round(hole!.away)} times the Earth–Sun distance away`,
      note: 'Its gravity bends the light of the stars behind it. The ring of hot gas is real, but it shines mostly in radio waves, so your eyes would not see it like this.',
      source: 'Mass and distance: GRAVITY Collaboration (2022).',
    });
  }

  /** Beside the black hole a star is seen away from its true direction and brighter, so what was clicked says where and how bright. */
  function select(s: Star | null, seen?: { dir: Vec3; mag: number }) {
    const chosen: Selection | null = s && { dir: seen?.dir ?? directionTo(s), size: 0, star: s };
    show(chosen);
    if (s) {
      const d = describe(host, s, dust);
      const known = d.fromHere !== 'unknown';
      $('d-name').textContent = titleOf(s);
      showNumber(s, $('d-number'), () => selected === chosen);
      $('d-here').textContent = known ? `${d.fromHere} away` : 'Distance unknown';
      $('d-earth').textContent = known && !isSun(s) && !isSun(host) ? `${d.fromEarth} from Earth` : '';
      $('d-note').textContent = isSun(s) ? homeText(host, sun, dust) : `Magnitude ${seen?.mag.toFixed(1) ?? d.magnitude}`;
      $('d-source').textContent = d.source;
      const allowed = canVisit(s);
      $('go').hidden = allowed !== true;
      $('d-refusal').textContent = allowed === true || allowed === 'other-galaxy' ? '' : `This star ${REFUSALS[allowed]}`;
    }
    placeMarker();
  }

  function setHorizon(next: Frame) {
    frame = next;
    renderer.setSky(sky, frame, hole ? CORE_EYES : undefined);
    renderer.setHole(hole && { dir: hole.dir, radius: holeRadius(hole.away) });
    placeMarker();
  }

  function say(text: string, tryAgain?: () => void) {
    $('message').textContent = text;
    $('retry').hidden = !tryAgain;
    retry = tryAgain ?? (() => {});
  }

  function leave() {
    places.close();
    trip.abort();
    delete document.body.dataset.travelling;
  }

  /** The current sky stays until the new one is complete, so a sky with stars missing is never shown. */
  async function travel(to: string, load: (signal: AbortSignal) => Promise<() => void>, again: () => void) {
    const { signal } = (trip = new AbortController());
    document.body.dataset.travelling = '';
    select(null);
    say(`Travelling to ${to}…`);
    try {
      const enter = await load(signal);
      delete document.body.dataset.travelling;
      const rest = aim ?? missed;
      if (rest) look({ ...view, altitude: rest.altitude, fov: rest.fov });
      missed = null;
      enter();
      land();
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      delete document.body.dataset.travelling;
      say('The stars around that place could not be loaded, so you are still where you were.', again);
    }
  }

  async function visit(s: Star, landmark?: Landmark) {
    leave();
    const allowed = canVisit(s);
    if (allowed !== true) {
      if (allowed !== 'other-galaxy') say(`${titleOf(s)} ${REFUSALS[allowed]}`);
      return;
    }
    await travel(isSun(s) ? 'the Sun' : s.name ?? 'an unnamed star', async (signal) => {
      const next = computeSky(await store.around(s.pos, signal), s, dust);
      return () => {
        galaxy = null;
        arrive(s, next);
        if (landmark) showLandmark(landmark);
      };
    }, () => visit(s, landmark));
  }

  /** Beside the black hole. Its stars are made here, from measurements of how crowded they are. */
  async function visitCore(l: Landmark) {
    leave();
    await travel('the galactic core', async (signal) => {
      const stars = coreStars(await store.core(), CORE_SEED);
      const next = coreSky(stars);
      signal.throwIfAborted();
      return () => {
        galaxy = null;
        arrive(starAt(stars, 0), next, coreGlow());
        faceHole();
        show({ dir: hole!.dir, size: holeRadius(hole!.away), star: null, bare: true }, { name: l.name, note: l.note, source: l.source });
      };
    }, () => visitCore(l));
  }

  /** Something to look towards from wherever you are, if you are in our galaxy. */
  function lookTowards(l: Landmark) {
    if (galaxy || (hole && l.id !== 'sgra')) return visit(sun, l);
    leave();
    say('');
    if (hole) {
      faceHole();
      return selectHole();
    }
    showLandmark(l);
  }

  /** A place in another galaxy. Its glow was worked out beforehand, and comes with its stars. */
  async function visitAway(p: FarPlace, its: { id: string; name: string }) {
    leave();
    await travel(its.name.replace(/^(?=Large|Small)/, 'the '), async (signal) => {
      const { stars, glow } = await store.awaySky(p.id, signal);
      const s = starAt(stars, 0);
      const next = computeSky([stars], s, dust);
      return () => {
        galaxy = its;
        arrive(s, next, glow);
        // Our own galaxy is what everyone looks for first.
        face(directionTo(MILKY_WAY_PATCH));
        show({ dir: null, size: 0, star: null }, { name: p.name, note: `${p.note} The stars are placed at estimated depths, so their patterns are not the true ones.` });
      };
    }, () => visitAway(p, its));
  }

  function showStatus() {
    $('status').textContent = statusText(host, sky, glow, !objectsFailed).status;
    placeMarker();
  }

  function showGlow(next: GlowState) {
    glow = next;
    document.body.dataset.glow = next;
    showStatus();
  }

  const places = createPlaces({
    menu: $('menu'), button: $('places'), canvas, sun, stars: store.everywhere,
    state: () => ({ landmarks: objects?.landmarks ?? null, failed: objectsFailed, away, awayFailed, host }),
    go: (star, l) => void (star?.source === CORE ? visitCore(l!) : star ? visit(star, l) : lookTowards(l!)),
    goAway: visitAway,
    retry: () => {
      showObjects();
      findAway();
    },
    cards: `${import.meta.env.BASE_URL}cards/`,
  });

  /** Nebulae and galaxies. If they could not be loaded, every arrival tries again. */
  function showObjects() {
    const draw = () => {
      // At the core, nebulae are lost behind thick dust and a bright sky.
      patches = hole ? [] : patchesFrom(objects!.patches, galaxy?.name ?? null);
      renderer.setPatches(patches.map((p) => lookOf(p, host.pos, dust)));
    };
    if (objects) return draw();
    objectsFailed = false;
    places.refresh();
    store.objects().then((found) => {
      objects = found;
      draw();
      showStatus();
      places.refresh();
    }).catch((error) => {
      console.error(error);
      objectsFailed = true;
      showStatus();
      places.refresh();
    });
  }

  /** The list of other galaxies. */
  function findAway() {
    if (away) return;
    awayFailed = false;
    store.away().then((found) => (away = found), (error) => {
      console.error(error);
      awayFailed = true;
    }).then(() => places.refresh());
  }

  function arrive(s: Star, next: Sky, ready?: AwayGlow | Float32Array) {
    host = s;
    if (hole) look({ ...view, fov: FOV });
    hole = isCore(s) ? holeFrom(next.sources[0] as AwaySet) : null;
    sky = next;
    say('');
    $('place').textContent = galaxy?.name ?? (hole ? 'The galactic core' : titleOf(s));
    $('distance').textContent = isSun(s) ? 'The sky from Earth' : `${distanceFromEarth(s)} from Earth`;
    if (hole) $('number').textContent = `Beside the star ${s.name}`;
    else showNumber(s, $('number'), () => host === s);
    document.documentElement.style.setProperty('--star', accentFor(s.colourIndex));
    renderer.setGlow(ready ?? null);
    showGlow(ready ? 'shown' : 'working');
    if (ready) maker.forget();
    else {
      maker.ask(s.pos, next, (map) => {
        renderer.setGlow(map);
        showGlow(map ? 'shown' : 'failed');
      });
    }
    showObjects();
    findAway();
    places.refresh();
    const text = statusText(host, sky, glow, !objectsFailed);
    $('simulated').textContent = text.simulated;
    $('rest').textContent = text.rest ?? '';
    $('rest').hidden = text.rest === null;
    $('more').hidden = text.notes.length === 0;
    $('notes').replaceChildren(...text.notes.map((note) => {
      const li = document.createElement('li');
      li.textContent = note;
      return li;
    }));
    renderer.setGround(seedOf(s));
    select(null);
    setHorizon(frameFor(seedOf(s)));
  }

  /** Zooms on the middle. Beside the black hole it zooms on that, if it is in view. */
  function zoomed(wheelDelta: number): View {
    const next = zoomView(view, wheelDelta, hole ? HOLE_CLOSEST : CLOSEST);
    if (!hole || !renderer.project(hole.dir)) return next;
    const at = toHorizon(frame, hole.dir);
    // The closer you look, the nearer it comes to the middle.
    const kept = (next.fov / view.fov) ** 1.5;
    const aside = ((view.azimuth - at.azimuth + 540) % 360) - 180;
    return { ...next, azimuth: (at.azimuth + aside * kept + 360) % 360, altitude: Math.max(-10, Math.min(90, at.altitude + (view.altitude - at.altitude) * kept)) };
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
    if ('landing' in document.body.dataset) look(view);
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
    else if (pointers.size === 2) look(zoomed((before - spread()) * 4));
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!isClick || travelled >= 5) return;
    if (renderer.pickHole(e.clientX, e.clientY)) return selectHole();
    const k = renderer.pick(e.clientX, e.clientY);
    // Stars come first, because they stand in front of the nebulae.
    const patch = k === null ? renderer.pickPatch(e.clientX, e.clientY) : null;
    if (patch !== null) selectPatch(patches[patch]);
    else if (k === null) select(null);
    else select(starAt(sky.sources[sky.source[k]], sky.row[k]), { dir: [sky.dir[3 * k], sky.dir[3 * k + 1], sky.dir[3 * k + 2]], mag: sky.mag[k] });
  });
  canvas.addEventListener('lostpointercapture', (e) => pointers.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    look(zoomed(e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY));
  }, { passive: false });
  addEventListener('resize', () => requestAnimationFrame(placeMarker));
  $('more').addEventListener('toggle', placeMarker);

  addEventListener('keydown', (e) => {
    if (e.target === input || $<HTMLDialogElement>('about').open || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'm' || (places.isOpen && e.key === 'Escape')) {
      if (!e.repeat) places.toggle();
      return;
    }
    if (places.isOpen) return;
    const step = canvas.clientHeight / 14;
    const moves: Record<string, () => View> = {
      ArrowLeft: () => dragView(view, step, 0, canvas.clientHeight),
      ArrowRight: () => dragView(view, -step, 0, canvas.clientHeight),
      ArrowUp: () => dragView(view, 0, step, canvas.clientHeight),
      ArrowDown: () => dragView(view, 0, -step, canvas.clientHeight),
      '+': () => zoomed(-150),
      '=': () => zoomed(-150),
      '-': () => zoomed(150),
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
    visit(starAt(c, i));
    canvas.focus({ preventScroll: true });
  }
  function showResults() {
    const typed = input.value.trim() !== '';
    options = typed ? search(c, dust, input.value) : suggested;
    results.replaceChildren(...options.map((i, k) => {
      const option = document.createElement('div');
      option.id = `option-${k}`;
      option.setAttribute('role', 'option');
      const distance = document.createElement('small');
      distance.textContent = i === 0 ? 'home' : distanceFromEarth(starAt(c, i));
      option.append(titleOf(starAt(c, i)), distance);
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
    if (e.key === 'Escape') {
      if (results.hidden && places.isOpen) places.toggle();
      closeResults();
    }
    else if (e.key === 'Enter') {
      if (!results.hidden && options.length) choose(options[active]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.hidden) showResults();
      else if (options.length) highlight((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    }
  });

  // These act on the sky, so they bring it back.
  document.querySelector('.tools')!.addEventListener('click', () => places.close(), { capture: true });
  $('surprise').addEventListener('click', () => visit(starAt(c, surprise(c, Math.random))));
  $('go').addEventListener('click', () => {
    if (selected?.star) visit(selected.star);
    canvas.focus({ preventScroll: true });
  });
  $('retry').addEventListener('click', () => {
    retry();
    canvas.focus({ preventScroll: true });
  });
  $('close').addEventListener('click', () => select(null));
  $('rotate').addEventListener('click', () => setHorizon(opposite(frame)));
  $('about-open').addEventListener('click', () => $<HTMLDialogElement>('about').showModal());
  $('home').addEventListener('click', () => {
    if (isSun(host)) {
      // A trip under way has its own message.
      if (!('travelling' in document.body.dataset)) say(homeText(host, sun, dust));
      return;
    }
    face(directionTo(sun));
    select(sun);
  });

  look(view);
  arrive(sun, sky);
  land();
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
    const store = new StarStore(`${import.meta.env.BASE_URL}data/`);
    await store.start();
    start(store, renderer, await store.around([0, 0, 0], new AbortController().signal));
  } catch (error) {
    console.error(error);
    fail(`The star catalogue could not be loaded.\n${import.meta.env.DEV
      ? 'Run "npm run data" in the project folder, then reload this page.'
      : 'Check your connection, then reload this page.'}`);
  }
}
