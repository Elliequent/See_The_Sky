/** The Places menu: a map of our part of the Galaxy from above, with a list beside it. */
import { accentFor } from './accent.ts';
import type { Away, FarPlace } from './away.ts';
import type { StarSet } from './catalogue.ts';
import { toGalactic } from './dust.ts';
import { distanceFromEarth, formatDistance, isAway, titleOf } from './explore.ts';
import type { Star } from './explore.ts';
import type { Group, Landmark } from './objects.ts';
import type { Vec3 } from './observer.ts';
import { MILKY_WAY_PATCH } from './objects.ts';
import { isSun, starColour } from './sky.ts';

/** How far the measured stars reach, in parsecs. The rim of the map. */
const REACH = 1000;
/** Only stars with at least this true brightness are dots on the map. */
const DOT_MAG = -1.6;
/** Parsecs from the middle of our galaxy to the rim of the map of galaxies. */
const FAR_REACH = 1_000_000;
/** How big each galaxy is drawn on that map, against the rim. Not to scale: they would be too small to see. */
const FAR_SIZE: Record<string, number> = { lmc: 0.03, smc: 0.022, m33: 0.045, m31: 0.085 };
const TINT = '#dfe5ff';

const GROUPS: Record<Group, string> = { clusters: 'Clusters', nebulae: 'Nebulae', stars: 'Stars', wonders: 'Wonders', galaxies: 'Galaxies' };
/** Circles on each map: how far out, as a share of its reach, and what to call them. */
const RINGS: [share: number, name: string, rim: boolean][] = [[500 / 3262, '500 light-years', false], [1500 / 3262, '1,500', false], [1, '3,260', true]];
const FAR_RINGS: [share: number, name: string, rim: boolean][] = [[200_000 / 3.26156e6, '200,000 light-years', false], [1e6 / 3.26156e6, '1 million', false], [1, '3.3 million', true]];
type Side = 'right' | 'left' | 'top' | 'bottom';
const SIDES: Side[] = ['right', 'left', 'bottom', 'top'];
/** The best side for each name on the map. Names not listed go on the right. */
const SIDE: Record<string, Side> = {
  sun: 'left', trappist: 'top', peg51: 'left', polaris: 'left', pleiades: 'left', taurus: 'left', bh1: 'left', ring: 'bottom', smc: 'left', sgra: 'left', core: 'right',
};

/**
 * Where a place is on the map: seen from above the Galaxy, galactic centre at the top, 1 at the rim.
 * Distance goes by its square root, which spreads out the crowd near the Sun.
 */
export function mapPoint(p: Vec3): { x: number; y: number } {
  const [ahead, left] = toGalactic(p);
  const away = Math.hypot(ahead, left);
  if (away === 0) return { x: 0, y: 0 };
  const r = Math.min(1, Math.sqrt(away / REACH)) / away;
  return { x: -left * r, y: ahead * r };
}

/** Two landmarks are at our galaxy's black hole, so the one you stand at is put a little to the side. */
function landmarkPoint(l: Landmark): { x: number; y: number } {
  const { x, y } = mapPoint(l.star?.pos ?? l.pos!);
  return l.id === 'core' ? { x: x + 0.07, y } : { x, y };
}

/** Where a galaxy is on the map of galaxies: as mapPoint, but with the middle of ours in the middle, and 1 at a million parsecs. */
export function localPoint(p: Vec3): { x: number; y: number } {
  const [ahead, left] = toGalactic([0, 1, 2].map((k) => p[k] - MILKY_WAY_PATCH.pos[k]) as Vec3);
  const away = Math.hypot(ahead, left);
  if (away === 0) return { x: 0, y: 0 };
  const r = Math.min(1, Math.sqrt(away / FAR_REACH)) / away;
  return { x: -left * r, y: ahead * r };
}

/** What the menu needs to know about the app. */
export interface PlacesState {
  /** Null until they are loaded. */
  landmarks: Landmark[] | null;
  failed: boolean;
  /** The other galaxies, or null until they are loaded. */
  away: Away | null;
  awayFailed: boolean;
  host: Star;
}

export interface Places {
  readonly isOpen: boolean;
  toggle(): void;
  /** Closes without moving the keyboard focus. */
  close(): void;
  /** Draws again, if open, after something changed. */
  refresh(): void;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

export function createPlaces(app: {
  menu: HTMLDialogElement;
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  sun: Star;
  stars: StarSet[];
  state: () => PlacesState;
  /** Without a star, a landmark is looked at from where you are. */
  go: (star: Star | null, landmark?: Landmark) => void;
  goAway: (place: FarPlace, galaxy: Away['galaxies'][number]) => void;
  retry: () => void;
  /** Where the small pictures are. */
  cards: string;
}): Places {
  const { menu, button, canvas, sun } = app;
  let group: Group = 'clusters';
  let lit = 'sun';
  let chart: HTMLCanvasElement | null = null;

  const isHere = (s: Star | null) => {
    const { host } = app.state();
    return s !== null && s.source === host.source && s.row === host.row;
  };

  /** One line of the list. */
  function line(id: string, star: Star | null, name: string, far: string, text: string, go: () => void) {
    const b = make('button');
    b.type = 'button';
    b.dataset.go = id;
    b.style.setProperty('--tint', star ? accentFor(star.colourIndex) : TINT);
    const here = isHere(star);
    if (here) b.setAttribute('aria-current', 'true');
    // Only downloaded once it is on show.
    const card = make('i');
    card.style.backgroundImage = `url("${app.cards}${id}.jpg")`;
    b.append(make('b', '', name), make('small', '', here ? 'You are here' : far), make('span', '', text), card);
    b.addEventListener('click', () => leaveFor(go));
    return b;
  }

  /** The Sun has no landmark, because it is home. */
  function row(star: Star | null, l?: Landmark) {
    const far = !l ? 'Home' : l.pos && l.id !== 'edge' ? formatDistance(Math.hypot(...l.pos)) : distanceFromEarth(star!);
    const which = star?.name ?? 'a star without a name';
    const stand = !l || !star || star.name === l.name ? '' : !l.pos || l.id === 'edge' ? ` You stand by ${which}.` : ` You stand by ${which}, ${formatDistance(l.off)} from it.`;
    return line(l?.id ?? 'sun', star, l?.name ?? 'The Sun', far, `${l?.text ?? 'Home. The sky you know, from Earth.'}${stand}`, () => app.go(star, l));
  }

  function farRow(p: FarPlace, away: Away) {
    const g = away.galaxies.find(({ id }) => id === p.galaxy)!;
    const text = `${p.text} ${formatDistance(Math.hypot(...g.pos))} away. ${Math.ceil(100 * p.simulated - 1e-9)}% of its stars are simulated.`;
    const b = line(p.id, p.star, p.name, g.name, text, () => app.goAway(p, g));
    b.dataset.in = g.id;
    return b;
  }

  const trips = new WeakMap<HTMLElement, { go: () => void; its?: Group }>();
  function pin(id: string, name: string, star: Star | null, at: { x: number; y: number }, inGroup: boolean, go: () => void, its?: Group) {
    const b = make('button', `pin${inGroup ? '' : ' dim'}`);
    b.type = 'button';
    // The list does the same for the keyboard, in a better order.
    b.tabIndex = -1;
    b.setAttribute('aria-hidden', 'true');
    b.dataset.go = id;
    b.style.setProperty('--tint', star ? accentFor(star.colourIndex) : TINT);
    position(b, at);
    b.append(make('span', '', name));
    trips.set(b, { go, its });
    // A finger can't hover, so its first tap only says what this is.
    let known = true;
    b.addEventListener('pointerdown', (e) => (known = e.pointerType !== 'touch' || pinAt(e, b).classList.contains('lit')));
    b.addEventListener('click', (e) => {
      const meant = e.detail ? pinAt(e, b) : b;
      const trip = trips.get(meant)!;
      if (known) return leaveFor(trip.go);
      if (trip.its && trip.its !== group) show(trip.its);
      light(meant.dataset.go!);
      menu.querySelector('.list .lit')?.scrollIntoView({ block: 'nearest' });
    });
    return b;
  }

  /** Where pins overlap, the one whose middle is nearest is meant, not the one on top. */
  function pinAt(e: MouseEvent, on: HTMLElement): HTMLElement {
    const from = (p: HTMLElement) => {
      const { x, y, width, height } = p.getBoundingClientRect();
      return Math.hypot(x + width / 2 - e.clientX, y + height / 2 - e.clientY);
    };
    return [...menu.querySelectorAll<HTMLElement>('button.pin:not(.dim)')].reduce((best, p) => (from(p) < from(best) ? p : best), on);
  }

  function position(e: HTMLElement, { x, y }: { x: number; y: number }) {
    e.style.left = `${50 + 49 * x}%`;
    e.style.top = `${50 - 49 * y}%`;
  }

  function leaveFor(go: () => void) {
    close();
    canvas.focus({ preventScroll: true });
    go();
  }

  /** A line and its pin light up together. A galaxy has one pin for all its places, which stands for the first. */
  function light(id: string) {
    const line = menu.querySelector<HTMLElement>(`.list :is([data-go="${id}"], [data-in="${id}"])`);
    lit = line?.dataset.go ?? id;
    for (const e of menu.querySelectorAll<HTMLElement>('[data-go]')) e.classList.toggle('lit', e.dataset.go === lit || e.dataset.go === line?.dataset.in);
    settleNames();
  }

  /** Puts each name on a side of its pin where it covers no other name. A name with no room is left out. */
  function settleNames() {
    const taken: DOMRect[] = [];
    const reach = menu.getBoundingClientRect();
    const fits = (a: DOMRect) => a.left >= 0 && a.right <= reach.width
      && taken.every((b) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    const toward = menu.querySelector('.toward');
    if (toward) taken.push(toward.getBoundingClientRect());
    taken.push(document.getElementById('simulated')!.getBoundingClientRect());
    const pins = [...menu.querySelectorAll<HTMLElement>('.pin')];
    const rank = (p: HTMLElement) => (p.classList.contains('lit') ? 0 : p.classList.contains('here') ? 1 : p.dataset.go === 'sun' ? 3 : 2);
    for (const p of pins.sort((a, b) => rank(a) - rank(b))) {
      const name = p.querySelector('span')!;
      name.hidden = false;
      if (getComputedStyle(name).display === 'none') continue;
      const first = SIDE[p.dataset.go ?? ''] ?? 'right';
      const side = [first, ...SIDES.filter((s) => s !== first)].find((s) => {
        name.className = s;
        return fits(name.getBoundingClientRect());
      });
      name.hidden = !side;
      if (side) taken.push(name.getBoundingClientRect());
    }
  }

  function show(next: Group) {
    group = next;
    draw();
  }

  function waiting(failed: boolean, what: string) {
    const note = make('div', 'waiting');
    note.append(make('p', '', failed ? `The list of ${what} could not be loaded.` : `Loading ${what}…`));
    if (failed) {
      const again = make('button', 'again', 'Try again');
      again.type = 'button';
      again.addEventListener('click', app.retry);
      note.append(again);
    }
    return note;
  }

  function draw() {
    const { landmarks, failed, away, awayFailed, host } = app.state();
    menu.replaceChildren();
    chart = null;
    if (!landmarks) {
      menu.append(waiting(failed, 'places'));
      return;
    }

    const side = make('div', 'side');
    const groups = make('div', 'groups');
    for (const [id, name] of Object.entries(GROUPS) as [Group, string][]) {
      const b = make('button', '', name);
      b.type = 'button';
      b.dataset.group = id;
      b.setAttribute('aria-pressed', String(id === group));
      b.addEventListener('click', () => {
        show(id);
        focusGroup();
      });
      groups.append(b);
    }
    const list = make('div', 'list');
    list.append(row(sun), ...landmarks.filter((l) => l.group === group).map((l) => row(l.star, l)));
    if (group === 'galaxies') {
      if (away) list.append(...away.places.map((p) => farRow(p, away)));
      else list.append(waiting(awayFailed, 'other galaxies'));
    }
    side.append(groups, list);

    const map = make('div', 'map');
    const disc = make('div', 'disc');
    chart = make('canvas');
    chart.setAttribute('role', 'img');
    const far = group === 'galaxies';
    chart.setAttribute('aria-label', far ? 'Map of our galaxy and four others near it, seen from above ours' : 'Map of the stars within 3,260 light-years of the Sun, seen from above the Galaxy');
    disc.append(chart);
    for (const [share, name, rim] of far ? FAR_RINGS : RINGS) {
      const ring = make('span', 'ring', name);
      const r = 49 * Math.sqrt(share);
      ring.style.left = `${50 - (rim ? 0 : r * Math.SQRT1_2)}%`;
      ring.style.top = `${rim ? 97 : 50 + r * Math.SQRT1_2}%`;
      disc.append(ring);
    }
    if (far) {
      disc.append(pin('sun', 'The Milky Way', sun, { x: 0, y: 0 }, true, () => app.go(sun)));
      for (const g of away?.galaxies ?? []) {
        const [first] = away!.places.filter((p) => p.galaxy === g.id);
        disc.append(pin(g.id, g.name, null, localPoint(g.pos), true, () => app.goAway(first, g), group));
      }
    } else {
      disc.append(make('span', 'toward', '↑ Galactic centre'));
      disc.append(pin('sun', 'The Sun', sun, mapPoint(sun.pos), true, () => app.go(sun)),
        ...landmarks.map((l) => pin(l.id, l.name, l.star, landmarkPoint(l), l.group === group, () => app.go(l.star, l), l.group)));
    }
    if (!far && !isAway(host) && !isSun(host) && !landmarks.some((l) => isHere(l.star))) {
      const here = make('div', 'pin here');
      here.style.setProperty('--tint', accentFor(host.colourIndex));
      here.title = titleOf(host);
      position(here, mapPoint(host.pos));
      here.append(make('span', '', 'You are here'));
      disc.append(here);
    }
    map.append(disc);
    menu.append(side, map);
    light(list.querySelector(`[data-go="${lit}"]`) ? lit : 'sun');
    drawChart();
  }

  function drawChart() {
    const g = chart?.getContext('2d');
    if (!chart || !g || !chart.clientWidth) return;
    const n = (chart.width = chart.height = Math.round(chart.clientWidth * devicePixelRatio));
    const [mid, r] = [n / 2, n * 0.49];
    const circle = (radius: number) => {
      g.beginPath();
      g.arc(mid, mid, radius, 0, 7);
    };
    const field = g.createRadialGradient(mid, mid, 0, mid, mid, r);
    field.addColorStop(0, '#141a33');
    field.addColorStop(1, '#070a18');
    g.fillStyle = field;
    circle(r);
    g.fill();
    if (group === 'galaxies') return drawGalaxies(g, mid, r, circle);
    for (const s of app.stars) {
      for (let i = 0; i < s.count; i++) {
        const mag = s.absMag[i];
        if (mag > DOT_MAG || Math.hypot(s.x[i], s.y[i], s.z[i]) > REACH) continue;
        const { x, y } = mapPoint([s.x[i], s.y[i], s.z[i]]);
        const bright = Math.min(5, DOT_MAG - mag);
        g.globalAlpha = Math.min(1, 0.3 + bright * 0.16);
        g.fillStyle = `rgb(${starColour(s.colourIndex[i]).map((v) => Math.round(255 * v ** (1 / 2.2))).join(' ')})`;
        g.beginPath();
        g.arc(mid + r * x, mid - r * y, (n / 900) * (0.8 + bright * 0.3), 0, 7);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    g.lineWidth = devicePixelRatio;
    g.strokeStyle = 'rgb(255 255 255 / 0.22)';
    for (const [share, , rim] of RINGS) {
      if (rim) continue;
      circle(r * Math.sqrt(share));
      g.stroke();
    }
    // Dashed, because it is where our measurements stop, not where the stars do.
    g.strokeStyle = '#dfe5ff';
    g.lineWidth = 2 * devicePixelRatio;
    g.setLineDash([n / 90, n / 110]);
    circle(r - g.lineWidth);
    g.stroke();
  }

  function drawGalaxies(g: CanvasRenderingContext2D, mid: number, r: number, circle: (radius: number) => void) {
    g.lineWidth = devicePixelRatio;
    g.strokeStyle = 'rgb(255 255 255 / 0.22)';
    for (const [share] of FAR_RINGS) {
      circle(r * Math.sqrt(share));
      g.stroke();
    }
    const blob = (x: number, y: number, size: number) => {
      const glow = g.createRadialGradient(mid + r * x, mid - r * y, 0, mid + r * x, mid - r * y, r * size);
      glow.addColorStop(0, 'rgb(255 236 205 / 0.9)');
      glow.addColorStop(0.3, 'rgb(190 200 255 / 0.35)');
      glow.addColorStop(1, 'rgb(150 170 255 / 0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, 2 * mid, 2 * mid);
    };
    blob(0, 0, 0.11);
    for (const { id, pos } of app.state().away?.galaxies ?? []) {
      const { x, y } = localPoint(pos);
      blob(x, y, FAR_SIZE[id] ?? 0.04);
    }
  }

  /** While the list is loading there is no button, so the menu itself holds the focus. */
  const focusGroup = () => (menu.querySelector<HTMLElement>('[aria-pressed="true"], .again') ?? menu).focus({ preventScroll: true });

  function open() {
    const { landmarks, away } = app.state();
    const here = landmarks?.find((l) => isHere(l.star));
    const far = away?.places.find((p) => isHere(p.star));
    if (here) group = here.group;
    if (far) group = 'galaxies';
    lit = far?.id ?? here?.id ?? 'sun';
    menu.show();
    canvas.inert = true;
    document.body.classList.add('places-open');
    button.setAttribute('aria-expanded', 'true');
    draw();
    focusGroup();
  }

  function close() {
    if (!menu.open) return;
    menu.close();
    canvas.inert = false;
    document.body.classList.remove('places-open');
    button.setAttribute('aria-expanded', 'false');
  }

  function toggle() {
    if (!menu.open) return open();
    close();
    button.focus({ preventScroll: true });
  }

  button.addEventListener('click', toggle);
  menu.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('button, .disc, .side')) toggle();
  });
  for (const kind of ['pointerover', 'pointermove', 'focusin'] as const) {
    menu.addEventListener(kind, (e) => {
      if (e instanceof PointerEvent && e.pointerType === 'touch') return;
      const over = (e.target as Element).closest<HTMLElement>('[data-go]');
      const meant = over && e instanceof PointerEvent && over.matches('.pin') ? pinAt(e, over) : over;
      if (meant && !meant.classList.contains('lit')) light(meant.dataset.go!);
    });
  }
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...menu.querySelectorAll<HTMLElement>('.list button:enabled')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = all[at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)];
    e.preventDefault();
    next?.focus();
  });
  addEventListener('resize', () => {
    if (!menu.open) return;
    settleNames();
    drawChart();
  });

  return {
    get isOpen() {
      return menu.open;
    },
    toggle,
    close,
    refresh() {
      if (!menu.open) return;
      const inside = menu.contains(document.activeElement);
      draw();
      if (inside) focusGroup();
    },
  };
}
