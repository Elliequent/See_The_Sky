/** The Places menu: a map of our part of the Galaxy from above, with a list beside it. */
import { accentFor } from './accent.ts';
import type { StarSet } from './catalogue.ts';
import { toGalactic } from './dust.ts';
import { distanceFromEarth, formatDistance, titleOf } from './explore.ts';
import type { Star } from './explore.ts';
import type { Group, Landmark } from './objects.ts';
import type { Vec3 } from './observer.ts';
import { isSun, starColour } from './sky.ts';

/** How far the measured stars reach, in parsecs. The rim of the map. */
const REACH = 1000;
/** Only stars with at least this true brightness are dots on the map. */
const DOT_MAG = -1.6;

const GROUPS: Record<Group, string> = { clusters: 'Clusters', nebulae: 'Nebulae', stars: 'Stars', wonders: 'Wonders' };
type Side = 'right' | 'left' | 'top' | 'bottom';
const SIDES: Side[] = ['right', 'left', 'bottom', 'top'];
/** The best side for each name on the map. Names not listed go on the right. */
const SIDE: Record<string, Side> = {
  sun: 'left', trappist: 'top', peg51: 'left', polaris: 'left', pleiades: 'left', taurus: 'left', bh1: 'left', ring: 'bottom',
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

/** What the menu needs to know about the app. */
export interface PlacesState {
  /** Null until they are loaded. */
  landmarks: Landmark[] | null;
  failed: boolean;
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
  go: (star: Star, landmark?: Landmark) => void;
  retry: () => void;
  /** Where the small pictures are. */
  cards: string;
}): Places {
  const { menu, button, canvas, sun } = app;
  let group: Group = 'clusters';
  let lit = 'sun';
  let chart: HTMLCanvasElement | null = null;

  const isHere = (s: Star) => {
    const { host } = app.state();
    return s.source === host.source && s.row === host.row;
  };

  /** One line of the list. The Sun has no landmark, because it is home. */
  function row(star: Star, l?: Landmark) {
    const b = make('button');
    b.type = 'button';
    b.dataset.go = l?.id ?? 'sun';
    b.style.setProperty('--tint', accentFor(star.colourIndex));
    const here = isHere(star);
    if (here) b.setAttribute('aria-current', 'true');
    const far = !l ? 'Home' : l.pos && l.id !== 'edge' ? formatDistance(Math.hypot(...l.pos)) : distanceFromEarth(star);
    const which = star.name ?? 'a star without a name';
    const stand = !l || star.name === l.name ? '' : !l.pos || l.id === 'edge' ? ` You stand by ${which}.` : ` You stand by ${which}, ${formatDistance(l.off)} from it.`;
    b.append(make('b', '', l?.name ?? 'The Sun'), make('small', '', here ? 'You are here' : far),
      make('span', '', `${l?.text ?? 'Home. The sky you know, from Earth.'}${stand}`));
    // Only downloaded once it is on show.
    const card = make('i');
    card.style.backgroundImage = `url("${app.cards}${l?.id ?? 'sun'}.jpg")`;
    b.append(card);
    b.addEventListener('click', () => choose(star, l));
    return b;
  }

  function pin(id: string, name: string, star: Star, l: Landmark | undefined, inGroup: boolean) {
    const b = make('button', `pin${inGroup ? '' : ' dim'}`);
    b.type = 'button';
    // The list does the same for the keyboard, in a better order.
    b.tabIndex = -1;
    b.setAttribute('aria-hidden', 'true');
    b.dataset.go = id;
    b.style.setProperty('--tint', accentFor(star.colourIndex));
    position(b, star.pos);
    b.append(make('span', '', name));
    // A finger can't hover, so its first tap only says what this is.
    let known = true;
    b.addEventListener('pointerdown', (e) => (known = e.pointerType !== 'touch' || lit === id));
    b.addEventListener('click', () => {
      if (known) return choose(star, l);
      if (l && l.group !== group) show(l.group);
      light(id);
      menu.querySelector(`.list [data-go="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    });
    return b;
  }

  function position(e: HTMLElement, p: Vec3) {
    const { x, y } = mapPoint(p);
    e.style.left = `${50 + 49 * x}%`;
    e.style.top = `${50 - 49 * y}%`;
  }

  function choose(star: Star, l?: Landmark) {
    close();
    canvas.focus({ preventScroll: true });
    app.go(star, l);
  }

  function light(id: string) {
    lit = id;
    for (const e of menu.querySelectorAll<HTMLElement>('[data-go]')) e.classList.toggle('lit', e.dataset.go === id);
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

  function draw() {
    const { landmarks, failed, host } = app.state();
    menu.replaceChildren();
    chart = null;
    if (!landmarks) {
      const note = make('div', 'waiting');
      note.append(make('p', '', failed ? 'The list of places could not be loaded.' : 'Loading places…'));
      if (failed) {
        const again = make('button', 'again', 'Try again');
        again.type = 'button';
        again.addEventListener('click', app.retry);
        note.append(again);
      }
      menu.append(note);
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
    if (group === 'wonders') {
      const later = make('button');
      later.type = 'button';
      later.disabled = true;
      later.append(make('b', '', 'Galactic centre'), make('small', '', 'Coming later'),
        make('span', '', 'Stars circling a giant black hole. Mostly simulated.'));
      list.append(later);
    }
    side.append(groups, list);

    const map = make('div', 'map');
    const disc = make('div', 'disc');
    chart = make('canvas');
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', 'Map of the stars within 3,260 light-years of the Sun, seen from above the Galaxy');
    disc.append(chart);
    for (const [ly, name] of [[500, '500 light-years'], [1500, '1,500'], [3260, '3,260']] as const) {
      const ring = make('span', 'ring', name);
      const r = 49 * Math.sqrt(ly / 3262);
      const rim = ly === 3260;
      ring.style.left = `${50 - (rim ? 0 : r * Math.SQRT1_2)}%`;
      ring.style.top = `${rim ? 97 : 50 + r * Math.SQRT1_2}%`;
      disc.append(ring);
    }
    disc.append(make('span', 'toward', '↑ Galactic centre'));
    disc.append(pin('sun', 'The Sun', sun, undefined, true), ...landmarks.map((l) => pin(l.id, l.name, l.star, l, l.group === group)));
    if (!isSun(host) && !landmarks.some((l) => isHere(l.star))) {
      const here = make('div', 'pin here');
      here.style.setProperty('--tint', accentFor(host.colourIndex));
      here.title = titleOf(host);
      position(here, host.pos);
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
    for (const ly of [500, 1500]) {
      circle(r * Math.sqrt(ly / 3262));
      g.stroke();
    }
    // Dashed, because it is where our measurements stop, not where the stars do.
    g.strokeStyle = '#dfe5ff';
    g.lineWidth = 2 * devicePixelRatio;
    g.setLineDash([n / 90, n / 110]);
    circle(r - g.lineWidth);
    g.stroke();
  }

  /** While the list is loading there is no button, so the menu itself holds the focus. */
  const focusGroup = () => (menu.querySelector<HTMLElement>('[aria-pressed="true"], .again') ?? menu).focus({ preventScroll: true });

  function open() {
    const { landmarks } = app.state();
    const here = landmarks?.find((l) => isHere(l.star));
    if (here) group = here.group;
    lit = here?.id ?? 'sun';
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
  for (const kind of ['pointerover', 'focusin'] as const) {
    menu.addEventListener(kind, (e) => {
      if (e instanceof PointerEvent && e.pointerType === 'touch') return;
      const id = (e.target as Element).closest<HTMLElement>('[data-go]')?.dataset.go;
      if (id && id !== lit) light(id);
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
