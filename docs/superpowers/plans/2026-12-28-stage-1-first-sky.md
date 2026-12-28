# Stage 1: First Sky Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local browser app where you pick a real star, sit under its night sky, look around, and identify what you see.

**Architecture:** Node scripts turn two published catalogues into one compact binary file. Pure TypeScript functions turn "standing at star N" into a list of visible stars. A Three.js layer draws that list, and a small DOM interface drives it.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, playwright-core (driving the installed Edge). Node 26 runs the `.ts` scripts directly.

**Spec:** `docs/superpowers/specs/2026-12-28-see-the-sky-design.md`

## Changes to the design (approved by Elaine, 2026-12-28)

Checked against the real Hipparcos data:

| Design rule | Problem found | Rule used here |
|---|---|---|
| Keep stars with distance error under 20% | Removes 677 of the 8,921 stars visible from Earth, including Alnilam in Orion's Belt | Stars visible from Earth (magnitude 6.5 or brighter) are always kept. The 20% rule applies to fainter stars |
| Destinations need error under 5% | Blocks Betelgeuse (13%), Rigel (9%), Deneb (14%), Antares (17%) | Destinations need error of 20% or less, and the uncertainty is shown |
| (not covered) | 206 stars visible from Earth have no usable distance | Shown only in the Sun's sky. Elsewhere they are left out and the panel gives the number |

## Global Constraints

- Naked-eye limit: magnitude 6.5. Zooming never reveals fainter stars.
- Real data only: no generated stars. The corner reads exactly `Simulated stars: 0%`.
- Destinations: within 1,000 parsecs of the Sun, distance error 20% or less. Stars with no recorded error (Gliese entries) are allowed and shown as "uncertainty not recorded".
- Distances are shown in light-years (1 pc = 3.26156 ly). Coordinates are parsecs, Sun at the origin, equatorial axes as in HYG.
- No server; output is static files. No requests to outside services when the app runs.
- `data/raw/` and `public/data/` are git-ignored.
- No dust, Milky Way glow, nebulae, galaxies or Gaia data: those are stages 2 to 4.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A download returns an error page or a cut-off file (both happened while planning): the build stops with a clear message and never writes a sky from it. *Task 1*
2. Two stars share identical coordinates, as many catalogued pairs do: no crash or NaN; the companion is left out and counted. *Task 2*
3. A companion is dazzlingly bright (Alpha Centauri B is about -18.8 from A): drawn as a capped glare, not a screen-filling blob. *Task 2*
4. Someone searches with odd case, extra spaces, or a name with no match: matches are forgiving, and no match says so. *Task 4*
5. `stars.bin` is missing or graphics are unavailable: a readable message, not a black page that looks like an empty sky. *Task 5*

## Files

| File | Responsibility |
|---|---|
| `scripts/fetch-data.ts` | Download and validate raw catalogues |
| `scripts/build-catalogue.ts` | Filter, merge, write `stars.bin` and `names.json` |
| `src/catalogue.ts` | File format: types, encode, decode |
| `src/sky.ts` | Visible stars, brightness, colour |
| `src/observer.ts` | Horizon and view direction |
| `src/explore.ts` | Destinations, search, status text, star details |
| `src/render.ts` | Three.js drawing and picking |
| `src/main.ts`, `index.html`, `src/style.css` | Interface |
| `tests/*.test.ts`, `tests/browser-check.ts` | Unit tests and real-browser check |

---

### Task 1: Project and star catalogue

**Files:** Create `package.json`, `tsconfig.json`, `.gitignore`, `scripts/fetch-data.ts`, `scripts/build-catalogue.ts`, `src/catalogue.ts`, `tests/catalogue.test.ts`

**Interfaces, produces:**

```ts
// src/catalogue.ts
export const NO_DISTANCE = 1;            // flag bit
export interface Catalogue {
  count: number;
  x: Float64Array; y: Float64Array; z: Float64Array; // parsecs; unit vector if NO_DISTANCE
  absMag: Float32Array;                  // apparent magnitude from Earth if NO_DISTANCE
  colourIndex: Float32Array;             // B-V, NaN if unmeasured
  distError: Float32Array;               // fraction, NaN if not recorded
  flags: Uint8Array;
  names: StarName[];                     // same order; index 0 is the Sun
}
export interface StarName { name: string; aliases: string[] }
export function encode(c: Omit<Catalogue, 'names'>): ArrayBuffer;
export function decode(buf: ArrayBuffer, names: StarName[]): Catalogue; // throws on bad magic, length or name count
// scripts/fetch-data.ts
export function validateHyg(text: string): void;   // throws Error
export function validateHip2(text: string): void;  // throws Error
// scripts/build-catalogue.ts
export function buildCatalogue(hygCsv: string, hip2Tsv: string): Catalogue;
```

**Sources:**
- HYG v4.1: `https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv` (119,626 rows; quoted CSV). `dist >= 100000` means unknown.
- Hipparcos 2007 errors: `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/311/hip2&-out=HIP&-out=Plx&-out=e_Plx&-out.max=unlimited` (117,955 rows; `#` comments, then three heading lines).

- [x] **Step 1:** `git init`; set up the project. Scripts: `data` (fetch, then build), `dev`, `build` (type-check, then Vite), `test` (Vitest), `check` (browser check). Commit the existing design and this plan first.
- [x] **Step 2:** Write failing tests with small inline fixtures:
  - `validateHip2('<!doctype html>...')` and `validateHyg('<html>')` throw `/not a star catalogue/`
  - a valid heading with 50,000 rows throws `/incomplete/` (minimums: HYG 119,000, Hipparcos 117,000)
  - `decode(encode(c), names)` returns equal arrays, NaN included; a truncated buffer throws
  - `buildCatalogue` keeps a magnitude 5 star with 30% error; drops a magnitude 8 star with 30% error; keeps a magnitude 8 star with 10% error; keeps a faint star with no HIP number and a known distance; flags a magnitude 4 star with `dist` 100000 as `NO_DISTANCE`; drops a magnitude 8 one
  - error is `e_Plx / Plx`; zero or negative parallax counts as over 20%
  - the Sun is index 0 at exactly (0, 0, 0)
- [x] **Step 3:** Run `npm test`. Expected: fails, functions missing.
- [x] **Step 4:** Implement. Downloads run in parallel, go to a temporary name, and are renamed only after validation. Existing valid files are reused. Display name: `proper`, else Bayer/Flamsteed with constellation, else `HIP n`, else Gliese name, else `HYG id`. All other identifiers become aliases.
- [x] **Step 5:** Run `npm test`, then `npm run data`. Expected: tests pass; the build prints counts and exits with an error unless exactly 206 stars are flagged `NO_DISTANCE` and 8,920 stars other than the Sun are magnitude 6.5 or brighter from Earth.
- [x] **Step 6:** Check the HYG repository's licence, and record it and both credits in `README.md`. Commit.

### Task 2: What is visible from here

**Files:** Create `src/sky.ts`, `tests/sky.test.ts`

**Interfaces, consumes:** `Catalogue`, `NO_DISTANCE`. **Produces:**

```ts
export const MAG_LIMIT = 6.5;
export interface Sky {
  host: number; count: number;
  index: Uint32Array;        // catalogue index of each visible star
  dir: Float32Array;         // 3 per star, unit vectors, catalogue axes
  mag: Float32Array;
  omittedNoDistance: number; // 0 when host is the Sun
  omittedCoincident: number; // same position as the host
}
export function apparentMag(absMag: number, pc: number): number;
export function computeSky(c: Catalogue, host: number): Sky;
export function starColour(bv: number): [number, number, number]; // linear RGB, brightest channel 1
export function starLook(mag: number): { size: number; alpha: number };
```

- [x] **Step 1:** Write failing tests:
  - `apparentMag(4.85, 10)` is 4.85; the Sun at 1.3248 pc is 0.46 (±0.01)
  - the Sun is visible from 21.3 pc and not from 21.5 pc
  - the host is never in its own sky
  - a star at the host's exact position is left out, `omittedCoincident` is 1, and no value is NaN
  - `NO_DISTANCE` stars appear from the Sun with their stored magnitude; from elsewhere they are counted as omitted
  - `starColour(-0.3)` has blue as its largest channel, `starColour(1.8)` has red, and `starColour(NaN)` is `[1, 1, 1]`
  - `starLook`: size and alpha never decrease as stars brighten; alpha at 6.5 is 0.12; size at -18.8 is 40
- [x] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [x] **Step 3:** Implement. Do subtraction in 64-bit before normalising. Colour: B-V to temperature by the Ballesteros formula, then the Planckian locus to linear sRGB. Look: `alpha = min(1, 0.12 * 10^(0.24 * (6.5 - mag)))`, `size = min(40, 2 + 1.1 * max(0, 2.6 - mag))` pixels.
- [x] **Step 4:** Add tests against the built file, which fail with "run npm run data" if it is absent:
  - from the Sun: 8,920 visible; the brightest is Sirius
  - from Rigil Kentaurus: the Sun is at 0.46 (±0.02), within 1° of RA 219.9° + 180°, Dec +60.8° (in Cassiopeia); Toliman is brighter than -18
- [x] **Step 5:** Run `npm test`. Expected: pass. Commit.

### Task 3: Horizon and looking around

**Files:** Create `src/observer.ts`, `tests/observer.test.ts`

**Interfaces, produces:**

```ts
export type Vec3 = [number, number, number];
export interface Frame { up: Vec3; north: Vec3; east: Vec3 }  // orthonormal, catalogue axes
export interface View { azimuth: number; altitude: number; fov: number } // degrees; azimuth from north through east
export function frameFor(host: number, flipped: boolean): Frame;
export function toHorizon(f: Frame, d: Vec3): { azimuth: number; altitude: number };
export function dragView(v: View, dx: number, dy: number, heightPx: number): View;
export function zoomView(v: View, wheelDelta: number): View;
export function faceDirection(host: number, flipped: boolean, d: Vec3, v: View): { flipped: boolean; view: View };
```

- [x] **Step 1:** Write failing tests:
  - a frame is orthonormal and identical on repeated calls; different hosts give different `up`
  - flipping negates `up`, so every direction is above one of the two horizons
  - `toHorizon` returns altitude 90 for `up`, and azimuth 90 with altitude 0 for `east`
  - altitude stays within -10 to 90 and azimuth within 0 to 360 after large drags; fov stays within 20 to 100
  - `faceDirection` flips the horizon when the target is below it, and the result centres the target (±0.01°)
- [x] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [x] **Step 3:** Implement. Derive `up` from a seeded hash of the host index, spread evenly over the sphere. Dragging keeps the sky under the pointer: degrees moved = pixels × fov / height.
- [x] **Step 4:** Run `npm test`. Expected: pass. Commit.

### Task 4: Finding and describing stars

**Files:** Create `src/explore.ts`, `tests/explore.test.ts`

**Interfaces, consumes:** `Catalogue`, `Sky`, `apparentMag`. **Produces:**

```ts
export const LY_PER_PC = 3.26156;
export const SUGGESTED: string[]; // Sol, Rigil Kentaurus, Sirius, Vega, Polaris, Alcyone, Betelgeuse, Rigel, Antares, Deneb
export type Refusal = 'too-far' | 'too-uncertain' | 'no-distance';
export function canVisit(c: Catalogue, i: number): true | Refusal;
export function search(c: Catalogue, query: string, limit?: number): number[]; // default 8
export function surprise(c: Catalogue, random: () => number): number;          // always visitable
export function statusText(c: Catalogue, sky: Sky): { status: string; simulated: string; notes: string[] };
export function describe(c: Catalogue, host: number, i: number): {
  name: string; fromHere: string; fromEarth: string; magnitude: string; source: string };
export function homeText(c: Catalogue, host: number): string;
```

- [x] **Step 1:** Write failing tests:
  - `search('  BETELgeuse ')` finds Betelgeuse first; exact match, then prefix, then substring; empty and unmatched queries return `[]`; "Sun" finds the Sun
  - every `SUGGESTED` name exists in the built catalogue and `canVisit` is true
  - each `Refusal` is returned for a matching fixture
  - `simulated` is exactly `Simulated stars: 0%`
  - status is `Measured sky` within 10 pc of the Sun, and `Measured sky, incomplete: dim nearby stars are missing from this catalogue` beyond it
  - `notes` include the host's distance uncertainty (or "uncertainty not recorded"), and each non-zero omitted count
  - `homeText` from Betelgeuse says the Sun is too faint to see; from Sirius, that it is visible, with its magnitude; from the Sun, that you are home
- [x] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [x] **Step 3:** Implement. The 10 pc limit is where Hipparcos (complete to about magnitude 7.3) stops catching every Sun-like neighbour.
- [x] **Step 4:** Run `npm test`. Expected: pass. Commit.

### Task 5: The sky on screen

**Files:** Create `src/render.ts`, `src/main.ts`, `index.html`, `src/style.css`, `tests/browser-check.ts`

**Interfaces, consumes:** everything above. **Produces:**

```ts
export class SkyRenderer {
  constructor(canvas: HTMLCanvasElement);          // throws if WebGL is unavailable
  setSky(c: Catalogue, sky: Sky, frame: Frame): void;
  setView(v: View): void;
  pick(px: number, py: number): number | null;     // catalogue index within 12 px, above the horizon
}
```

- [x] **Step 1:** Write `tests/browser-check.ts`. It starts the app itself, drives Edge through playwright-core (`channel: 'msedge'`), saves screenshots to `test-output/` (git-ignored), always stops what it started, and asserts:
  - no console errors, and no requests to other hosts
  - the canvas has non-black pixels above the horizon
  - searching "sirius" and pressing Enter changes the place name to Sirius
  - `Simulated stars: 0%` is visible
  - "Face the Sun" from Sirius, then clicking the centre, opens the Sun's details
  - "Rotate horizon" changes the picture; a drag changes the picture
  - an unmatched search shows `No star found`
  - with `stars.bin` blocked, the page shows `The star catalogue could not be loaded`
  - with WebGL disabled, the page shows `This browser cannot draw the sky`
- [x] **Step 2:** Run `npm run check`. Expected: fails, no page.
- [x] **Step 3:** Implement the renderer. One `Points` object with a custom shader and additive blending; soft round falloff; faint stars' colours blended towards white (60% at magnitude 6.5, 0% at 1.5). The ground is opaque and near-black, with a very slightly lighter horizon line. Draw only when something changes. Account for display pixel ratio in size and picking.
- [x] **Step 4:** Implement the interface. Full-window sky. Top left: place name, search, suggestions, Surprise me. Bottom left: Face the Sun, Rotate horizon. Bottom right: status and simulated percentage, always visible. Details panel on click, with "Go to this star" or the reason it can't be visited. Dim, low-contrast-glare styling with readable text; every control works by keyboard, and arrow keys look around. An About panel holds data credits.
- [x] **Step 5:** Run `npm test`, `npm run build` and `npm run check` together. Expected: all pass.
- [x] **Step 6:** Look at the screenshots. From Earth, find Orion in its familiar shape, not mirrored. Check that stars are points, not discs, and that Alpha Centauri's companion is not screen-filling. Commit.

### Task 6: Finish

- [x] **Step 1:** Complete `README.md`: what it is, how to run it (`npm install`, `npm run data`, `npm run dev`), known limits of stage 1, and credits.
- [x] **Step 2:** Update the design document with the approved rule changes above.
- [x] **Step 3:** From a fresh clone in a temporary folder, follow the README exactly. Expected: the app runs. Commit.
