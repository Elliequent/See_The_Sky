# Stage 3: Soft Light and Places Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every sky has a bright, coloured Milky Way glow, nebulae and nearby galaxies, and a star map leads to 22 landmarks.

**Architecture:** Scripts turn the star blocks into a 1 MB file of boxed starlight, and a curated list into a small objects file. A web worker adds up the boxes for each viewpoint into an all-sky picture, which a shader draws behind the stars together with the nebulae and galaxies. Places is a separate interface module that hands a star and a landmark to the existing `visit`.

**Tech Stack:** As stage 2 (TypeScript, Vite, Three.js, Vitest, playwright-core). No new packages.

**Spec:** `docs/superpowers/specs/2026-12-30-stage-3-soft-light-design.md`, under `docs/superpowers/specs/2026-12-28-see-the-sky-design.md`

## Decisions made while planning

| Question | Decision | Why |
|---|---|---|
| Box file format | Box centres only, no average position inside each box | Trial: same accuracy, 0.9 MB instead of 1.4 MB |
| Named stars in the glow | Included, one by one, when too faint to see | They are always loaded. The mock-up left them out, so the real glow is slightly brighter |
| Nebula and galaxy positions, sizes, brightness | OpenNGC (CC BY-SA 4.0), overridden only with a cited source | Checked: it lists all seven nebula landmarks and the four galaxies |
| How bright a patch looks | Worked out from its published brightness and size, in the same units as the glow, then multiplied by the same 3 | No hand-tuned brightness per object |
| Fewer than 50 nebulae | Accepted | OpenNGC often lists a nearby star's brightness as a nebula's. Those are left out unless a proper source is found |
| Notes on arrival | Reuse the star details panel | Its placing is already tested on small screens |
| Pictures in the Places list | Taken from the finished app, kept in git | About 23 small files |

## Global Constraints

- All stage 1 and 2 constraints still hold: magnitude 6.5 limit, no generated stars, `Simulated stars: 0%` always visible, destinations within 1,000 pc and 20% error, no requests to outside services when the app runs, raw and prepared star data out of git.
- Turn up what is real, never add what isn't. Glow and patches are drawn at **3** times measured light, colour strength **2.1**. No slider.
- Opening the app downloads at most 2 MB more than before (it was 15.7 MB), and stays under 20 MB. Places pictures load only when the map opens.
- Status text exactly, in order of what applies:
  - `Measured sky. Adding the Milky Way's glow…`
  - `Measured sky, with its glow and colours turned up.`
  - `Measured sky. The Milky Way's glow could not be loaded.`
  - Near the edge, `Measured sky` becomes `Near the edge of the map` in each.
  - If only the objects file fails, add `Nebulae and galaxies could not be loaded.`
- Gaia BH1 note exactly: `This star circles a black hole. You can't see the hole itself, because it gives off no light.`
- Glow in the design's trial limits: total within 2%, typical difference 5% or less, and nine-tenths of the brighter sky within 14%.
- Every object and landmark records where its numbers come from. One without a sound source is left out; if it is a landmark, stop and ask Elaine.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Travelling again before the glow is ready: the old place's glow must never appear over the new sky. *Task 5*
2. Standing inside or right beside a nebula, or on a landmark star: no blank screen, no ring around nothing. *Tasks 4, 7*
3. The glow or objects file is missing, or the graphics reset: stars still work, and the glow returns. *Task 5*
4. A slow phone: the page stays responsive while the glow is worked out. *Tasks 5, 9*
5. Typing "m" in the search box, or using Places by keyboard alone: M must not open the map while typing, and focus must go somewhere sensible. *Task 8*

## Files

| File | Change |
|---|---|
| `src/glow.ts` | New: box file format; light map for a viewpoint |
| `src/glow-worker.ts` | New: runs it in the background |
| `scripts/build-glow.ts` | New: star blocks to `public/data/glow.bin` |
| `scripts/objects.ts` | New: the curated list, with sources |
| `scripts/build-objects.ts` | New: checks it, looks stars up, writes `public/data/objects.json` |
| `src/objects.ts` | New: types; how an object looks from a place |
| `src/render.ts` | Soft light layer; picking patches |
| `src/loader.ts` | Loads the two new files |
| `src/places.ts` | New: the star map |
| `src/main.ts`, `src/explore.ts` | Arrivals, status, notes |
| `index.html`, `src/style.css`, `README.md` | Places, credits |
| `scripts/make-cards.ts`, `public/cards/` | New: pictures for the list |

---

### Task 1: Boxes of starlight

**Files:** Create `src/glow.ts`, `scripts/build-glow.ts`, `tests/glow.test.ts`. Modify `package.json`.

**Interfaces:**
- Consumes: `decodeBlock`, `StarSet`, `starColour`, `dimming`, `REDDENING`.
- Produces, in `src/glow.ts`:
  - `interface Boxes { near: number; far: number; edge: number; count: number; x, y, z: Float32Array; light: Float32Array; colourIndex: Float32Array; indexOf(p: Vec3): number }`. Positions are box centres in parsecs. `light` is the sum of `10 ** (-0.4 * absMag)`. `colourIndex` is weighted by light. `indexOf` gives the box holding a position, or -1.
  - `fillBoxes(sets: Iterable<Block>): Boxes`, `encodeBoxes(b: Boxes): ArrayBuffer`, `decodeBoxes(buf: ArrayBuffer): Boxes`
- Values: `near` 50 pc inside a cube reaching `edge` 1,250 pc along each axis, `far` 100 pc outside it. Only mid and near blocks go in; bright stars are always loaded and are added one by one. Colour missing: use 0.7.

- [ ] **Step 1: Write the failing tests**
  - `adds stars in the same box`: two stars of absolute magnitude 5 at (10,10,10) and (20,20,20) give one box with light `2 * 10 ** -2`, centred on (25,25,25)
  - `weights colour by light`: magnitudes 0 and 5 with colours 0 and 1 give `0.01 / 1.01` (to 3 places)
  - `uses bigger boxes past the edge`: a star at (1300,0,0) has centre (1350,50,50)
  - `keeps boxes apart across the origin`: (-1,0,0) and (1,0,0) are two boxes
  - `survives being written and read`: 1,000 seeded random stars; light within 1%, colour within 0.01, positions and `indexOf` equal
  - `rejects a damaged file`: truncated buffer throws `Glow file is damaged`
- [ ] **Step 2: Run** `npx vitest run tests/glow.test.ts`. Expected: FAIL, `src/glow.ts` not found.
- [ ] **Step 3: Implement.** Store each column separately so gzip works well: gaps between sorted box numbers as variable-length whole numbers, light as 16-bit logarithm, colour as one byte.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Write `scripts/build-glow.ts`:** read every mid and near block listed in `blocks/index.json`, write gzipped `public/data/glow.bin`. It stops with an error if the light in the boxes differs from the light of the stars read by more than 0.1%, or the file is over 1.5 MB. Add `"data:glow": "node scripts/build-glow.ts"` and put it at the end of `data`.
- [ ] **Step 6: Run** `npm run data:glow`. Expected: about 426,000 boxes, about 0.9 MB, under a minute.
- [ ] **Step 7: Commit** `Add up starlight into boxes`

### Task 2: The glow from any place

**Files:** Modify `src/glow.ts`, `tests/glow.test.ts`.

**Interfaces:**
- Produces:
  - `const MAP_WIDTH = 720`, `MAP_HEIGHT = 360`
  - `interface Visible { x, y, z, absMag, colourIndex: Float32Array }`: stars drawn one by one that came from mid or near blocks
  - `glowMap(boxes: Boxes, dust: Dust, singles: StarSet[], visible: Visible, place: Vec3): Float32Array`. Length `720 * 360 * 3`, linear RGB, in units of a magnitude 10 star per square degree. Galactic axes: row 0 is the north pole, column 0 is longitude 0, longitude increases with column. `singles` are the named and bright stars.
- Rules:
  - Singles brighter than `MAG_LIMIT` from here, or without a distance, are skipped.
  - Visible stars' light is taken out of their boxes, never leaving less than 0.
  - A box seen larger than 0.03 radians is split into up to 8 parts per side, each with its own dust.
  - Reddening is `dimming / REDDENING`, colour from `starColour` scaled to a luminance of 1.
  - Smoothed by a Gaussian of 1 degree, allowing for rows near the poles being shorter.

- [ ] **Step 1: Write the failing tests**
  - `puts light in the right direction`: one box towards galactic longitude 90 has its peak in column 180, row 180 (each ±1)
  - `keeps all the light`: no dust, one faint star's worth of light at 500 pc; map summed over sky area equals `10 ** (-0.4 * (m - 10))` within 1%
  - `does not smear the poles`: the same at the north pole, within 2%
  - `does not count a visible star twice`: a box whose only star is in `visible` gives an all-zero map
  - `leaves out singles the eye can see`: a named star at magnitude 6 adds nothing; at magnitude 7 it adds light
  - `dust dims and reddens`: with `evenDust(0.002)` the total falls and red divided by blue rises
  - `matches adding up every star` (real data): at the Sun, against a star-by-star sum of all blocks, computed in the test over one star in 20 and scaled up; total within 3%, median difference over areas brighter than average within 8%. The limits are wider than the design's because sampling adds noise.
- [ ] **Step 2: Run.** Expected: FAIL, `glowMap` not exported.
- [ ] **Step 3: Implement `glowMap`.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Full comparison, once.** In the scratchpad, run the star-by-star sum in full for the Sun, the Gaia BH1 star and Theta-2 Orionis, split into 6 parallel parts. Expected: within the limits in Global Constraints, and under 5 seconds for each `glowMap`. Record the numbers in the ledger.
- [ ] **Step 6: Commit** `Work out the glow from any place`

### Task 3: Nebulae, galaxies and landmarks

**Files:** Create `scripts/objects.ts`, `scripts/build-objects.ts`, `src/objects.ts`, `tests/objects.test.ts`. Modify `scripts/fetch-data.ts`, `package.json`, `src/loader.ts`, `tests/loader.test.ts`.

**Interfaces:**
- Produces, in `src/objects.ts`:
  - `type Kind = 'gas' | 'dust' | 'shell' | 'galaxy'` (glowing gas, starlit dust, round nebula from a dying star, galaxy)
  - `interface Patch { id: string; name: string; kind: Kind; what: string; pos: Vec3; long: number; wide: number; tilt: number; light: number; source: string }`. `pos` in parsecs. `long` and `wide` are half-lengths in parsecs. `tilt` in degrees, north through east as seen from the Sun. `light` is luminosity in V as `10 ** (-0.4 * absMag)`, with dust removed.
  - `type Group = 'clusters' | 'nebulae' | 'stars' | 'wonders'`
  - `interface Landmark { id: string; group: Group; name: string; text: string; note: string; pos: Vec3 | null; star: Star; off: number; patch: string | null; source: string }`. `off` is parsecs from star to landmark; `pos` is null when you stand on it.
  - `interface Objects { patches: Patch[]; landmarks: Landmark[] }`
- `StarStore.objects(): Promise<Objects>` and `StarStore.boxes(): Promise<Boxes>`, each fetched once and fetched again after a failure.

- [ ] **Step 1: Download.** Add OpenNGC `NGC.csv` and `addendum.csv` (`https://github.com/mattiaverga/OpenNGC/raw/refs/heads/master/database_files/`) to `fetch-data.ts`, each with a check on its header and row count (over 13,000 and over 50).
- [ ] **Step 2: Write the curated list** in `scripts/objects.ts`: OpenNGC name, kind, distance in parsecs, distance source, and overrides with their source. Start from every PN, HII, SNR, Cl+N, Neb, EmN and RfN in OpenNGC that would be brighter than magnitude 9 or wider than 25 arcminutes. For each, look up the distance (measured parallax of its star or cluster first) and check that the brightness is the nebula's, not a star's. Leave out any that fails. Must include Orion, Helix, Dumbbell, Ring, Veil, North America, Andromeda, Triangulum and both Magellanic Clouds.
- [ ] **Step 3: Write the landmarks** in the same file: the 22 from the design with texts from the star map mock-up. Star given by name or Gaia number. For a landmark that is not a star: the nearest visitable star, found with a `--nearest` option that lists the closest five. Taurus stands by a star at the cloud's near side; edge of the map by 26 Cephei; clusters by a member.
- [ ] **Step 4: Write the failing tests**
  - `every object says where its numbers come from`: no empty `source`
  - `places Orion correctly`: direction from the Sun within 0.1° of RA 83.82, dec -5.39; distance 380 to 430 pc
  - `has all 22 landmarks in their groups`: counts 4, 7, 6, 5
  - `every landmark's star can be visited`: `canVisit(star) === true`
  - `stands close to each landmark`: `off * LY_PER_PC <= 15` whenever `pos` is not null, except the edge of the map
  - `points every patch link at a real patch`
  - `store asks again after a failed download`, `store downloads objects once` in `loader.test.ts`
- [ ] **Step 5: Run.** Expected: FAIL, `objects.json` missing.
- [ ] **Step 6: Implement `build-objects.ts`,** `"data:objects"`, and the store methods. Light is turned into luminosity with `dimming` from the Sun; galaxies beyond the dust map use the same rule.
- [ ] **Step 7: Run** `npm run data:objects`, then the tests. Expected: PASS. It prints the number of nebulae, and each one left out with the reason.
- [ ] **Step 8: Commit** `Add nebulae, galaxies and landmarks`

### Task 4: How a patch looks from here

**Files:** Modify `src/objects.ts`, `tests/objects.test.ts`.

**Interfaces:**
- Produces:
  - `interface PatchLook { dir: Vec3; axis: Vec3; long: number; wide: number; strength: number; tint: Vec3 }`. Angles in radians; `axis` is a unit vector along the long side, at right angles to `dir`; `strength` is central brightness in the glow's units.
  - `lookOf(p: Patch, place: Vec3, dust: Dust): PatchLook`
- Rules:
  - Shape is `exp(-2 * (distance from centre / half-length) ** 2)`, so central strength is total light divided by `pi * long * wide / 2` in square degrees.
  - Angular half-length is half-length divided by distance, at least 0.2°, at most 2π. Distance is never taken as less than a tenth of the nebula's size, so standing at the centre surrounds you.
  - `tint` has luminance 1: gas from (1.6, 0.74, 0.98), dust from (0.75, 0.95, 1.5), shell from (0.6, 1.15, 1.1), galaxy from (1, 1, 1).

- [ ] **Step 1: Write the failing tests**
  - `looks its published size from Earth`: Andromeda's half-length is 1.48° ± 0.05
  - `grows as you approach`: at half the distance, twice the angle, and the same strength with no dust
  - `surrounds you from inside`: at its centre, `long` is over π and all numbers are finite
  - `keeps its light when too small to see as a shape`: strength times area is unchanged by the 0.2° minimum
  - `dust dims it`: strength falls with `evenDust(0.002)`
  - `galaxies hardly move`: Andromeda's direction from the Sun and from Deneb differ by under 0.1°
- [ ] **Step 2: Run.** Expected: FAIL, `lookOf` not exported.
- [ ] **Step 3: Implement `lookOf`.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `Work out how nebulae look from anywhere`

### Task 5: Draw it

**Files:** Create `src/glow-worker.ts`. Modify `src/render.ts`, `src/main.ts`, `src/explore.ts`, `tests/explore.test.ts`, `tests/browser-check.ts`.

**Interfaces:**
- Produces:
  - `SkyRenderer.setPatches(looks: PatchLook[]): void`, `SkyRenderer.setGlow(map: Float32Array | null): void`. Null removes the glow at once; a map fades in over 0.6 s, or at once with reduced motion.
  - `glow-worker.ts` messages in: `{ kind: 'start', boxes: ArrayBuffer, dust: ArrayBuffer }`, `{ kind: 'singles', sets: StarSet[] }`, `{ kind: 'work', trip: number, place: Vec3, visible: Visible }`. Out: `{ trip: number, map: Float32Array }`.
  - `type GlowState = 'working' | 'shown' | 'failed'`; `statusText(host: Star, sky: Sky, glow: GlowState, objectsLoaded: boolean)`

- [ ] **Step 1: Write the failing tests** in `explore.test.ts`: each status text in Global Constraints, near and away from the edge.
- [ ] **Step 2: Run.** Expected: FAIL. Implement `statusText`, run again. Expected: PASS.
- [ ] **Step 3: Soft light layer.** One full-screen mesh behind the stars, using the light map as a half-float texture that wraps sideways. Use the mock-up's shader as approved: light times 3, colour strength 2.1, white balance (0.9, 0.98, 1.22), `lit = 0.62 * (1 - exp(-pow(strength / 340, 1.4)))`, light scaled so colour is kept, fading near the horizon with `smoothstep(-0.02, 0.22, altitude)`, and fine noise against banding. Colour strength and white balance apply to the glow only. Patches are uniforms; send only those within the view, at most 64, strongest first.
- [ ] **Step 4: Worker and arrivals.** `arrive` clears the glow, sets the patches and asks the worker. Each request carries a trip number and older answers are dropped. A new request replaces one still waiting. On failure the status says so, and the next arrival tries the download again.
- [ ] **Step 5: Browser checks,** each as its own check:
  - `glow`: from Earth facing the galactic centre, the middle of the sky is clearly brighter and redder after the glow arrives; status text matches; picture saved
  - `glowOrder`: hold the worker's boxes back, visit Deneb then Betelgeuse, release; the final glow equals the one from visiting Betelgeuse alone
  - `glowMissing`: `glow.bin` and then `objects.json` aborted; stars lit, right status text, no page errors
  - `insideNebula`: Theta-2 Orionis; over half the sky above the horizon is lit pink
  - `graphicsReset` also expects the glow back
  - Update texts in the existing checks that expect `Measured sky` exactly, and lit-pixel comparisons that the glow would disturb
- [ ] **Step 6: Run** `npm test` and `npm run check` side by side. Expected: all PASS, opening the app under 17.7 MB.
- [ ] **Step 7: Look at the pictures** beside the approved mock-up from Earth, the Gaia BH1 star and Theta-2 Orionis. Expected: same character, stars still clear against the glow.
- [ ] **Step 8: Commit** `Draw the glow, nebulae and galaxies`

### Task 6: Click a nebula

**Files:** Modify `src/render.ts`, `src/explore.ts`, `src/main.ts`, `tests/explore.test.ts`, `tests/browser-check.ts`.

**Interfaces:**
- Produces: `SkyRenderer.pickPatch(px: number, py: number): number | null`, an index into the last `setPatches`; `describePatch(host: Star, p: Patch): { fromHere: string; fromEarth: string; what: string; source: string }`

- [ ] **Step 1: Write the failing test** `describes a nebula`: Orion from the Sun gives a distance of 1,250 to 1,400 light-years and names its source.
- [ ] **Step 2: Run.** Expected: FAIL. Implement, run again. Expected: PASS.
- [ ] **Step 3: Selecting.** A star within the pick radius wins. Otherwise the smallest patch whose half-length covers the point. Patches wider than 60° can't be picked, because every click would hit them. The ring grows to fit the patch, up to a third of the screen. `#go` is hidden.
- [ ] **Step 4: Browser check** `nebulaDetails`: from Earth, face and click Andromeda; panel shows its name, both distances and source, no "Go to this star".
- [ ] **Step 5: Run the suites side by side.** Expected: PASS. **Commit** `Show details for nebulae and galaxies`

### Task 7: Arrive at a landmark

**Files:** Modify `src/main.ts`, `src/observer.ts`, `tests/observer.test.ts`, `tests/browser-check.ts`.

**Interfaces:**
- Produces: `visit(s: Star, landmark?: Landmark): Promise<void>`

- [ ] **Step 1: Write the failing test** `faces something below the horizon after turning it over`, if `observer.test.ts` does not already cover it for a direction straight down.
- [ ] **Step 2: Implement.** With `pos`: `faceDirection` towards it, then ring and note in the details panel. Without `pos`: face the Sun, no ring, note in the panel in the upper middle of the sky. Closing the panel or travelling removes the note.
- [ ] **Step 3: Browser check** `landmarks`: all 22 at 1280×800 and 390×780, split over four pages in parallel. For each: the right place name, the panel on screen and clear of name, dock and status, and the ring on screen only when `pos` exists. Gaia BH1 shows its exact note.
- [ ] **Step 4: Run the suites side by side.** Expected: PASS. **Commit** `Show each landmark on arrival`

### Task 8: The star map

**Files:** Create `src/places.ts`. Modify `index.html`, `src/style.css`, `src/main.ts`, `tests/browser-check.ts`. Create `tests/places.test.ts`.

**Interfaces:**
- Produces: `mapPoint(p: Vec3): { x: number; y: number }`, from above the Galaxy, galactic centre up, -1 to 1 at 1,000 pc; `openPlaces(landmarks: Landmark[], host: Star, go: (l: Landmark | 'home') => void): void`

- [ ] **Step 1: Write the failing tests:** the Sun at (0, 0); a star 1,000 pc towards the galactic centre at (0, 1); 500 pc towards longitude 90 at (-0.5, 0).
- [ ] **Step 2: Run.** Expected: FAIL. Implement `mapPoint`, run again. Expected: PASS.
- [ ] **Step 3: Build the menu** as a `<dialog>` following the approved star map mock-up: four group buttons, list with name, distance, text and the star you will stand by, map with the edge ring and "You are here", even for a star that is no landmark. The Sun is always listed, to go home. "Galactic centre" is shown as "Coming later" and disabled. The map's stars come from the named and bright stars already loaded.
- [ ] **Step 4: Button and keys.** Places sits beside the search box in the dock. M opens and closes it, but not while typing, with Ctrl, Alt or Meta held, or with About open. Esc closes. Focus moves to the current group on opening, back to the Places button on closing, and to the sky after choosing.
- [ ] **Step 5: Browser check** `places`, at 1280×800, 390×780, 360×640 and 740×360: every landmark can be chosen, labels in the shown group don't overlap each other or the "Galactic centre" label, nothing scrolls sideways, dock buttons fit. Keyboard only: open with M, choose, arrive. Typing "m" in search types it. If `objects.json` fails, Places says `The list of places could not be loaded.` with a Try again button.
- [ ] **Step 6: Run the suites side by side.** Expected: PASS. **Commit** `Add the Places star map`

### Task 9: Pictures, words and speed

**Files:** Create `scripts/make-cards.ts`, `public/cards/*.jpg`. Modify `src/places.ts`, `index.html`, `README.md`, `tests/browser-check.ts`.

- [ ] **Step 1: Cards.** Script opens each landmark in the real app, hides the interface, saves a 320×180 JPEG. All together under 500 KB. The browser check confirms none load before Places opens.
- [ ] **Step 2: Words.** About and README: describe the glow, colours and nebulae; remove "Not shown yet" and "not shown yet" lines; credit OpenNGC (Mattia Verga, CC BY-SA 4.0, with NED, HyperLeda, SIMBAD and HEASARC as it asks) and each distance source. README lists `data:glow` and `data:objects`.
- [ ] **Step 3: Slow computers.** In the browser check, slow the page's processor by 4 and arrive somewhere: dragging still moves the sky while the glow is worked out. Slow the worker by 4 as well and record the time. If over 15 seconds, split boxes into fewer parts on slow devices.
- [ ] **Step 4: Everything, side by side:** `npm test`, `npm run check`, `npm run build`. Expected: all PASS.
- [ ] **Step 5: Commit** `Add pictures and credits`

## After the last task

- Look at the saved pictures of every landmark on both screen sizes. Any sky with nothing to notice goes on the list for Elaine.
- Ask Elaine to try it before anything is merged or pushed. The version is tagged `v3.0` after approval.
