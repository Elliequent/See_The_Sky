# Stage 5: core and ground, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every sky a rocky ground of its own, and let people stand beside our galaxy's black hole.

**Architecture:** The ground is a separate Three.js scene made from a seed and drawn after the sky with its own camera, lit by summing the sky as drawn. The core sky is a star set made in the browser from a seed, a table of measured orbits and the measured crowding, then bent by the hole's gravity before it is drawn. Both reuse the existing travel, picking and label code.

**Tech Stack:** TypeScript, Vite 8, Three.js 0.188, Vitest 5, playwright-core driving Edge.

**Spec:** `docs/superpowers/specs/2026-12-31-stage-5-core-and-ground-design.md`

## Global Constraints

- Every star outside other galaxies and the core stays real: those skies read "Simulated stars: 0%".
- Places in other galaxies stay at or under 50%. The core is the only exception.
- On screen: "Simulated stars: over 99%"; "The ground is imagined."; "Mostly simulated sky."
- Hole: 4.297 million Suns at 8,277 pc. S301: a 83.0 mas, e 0.9832, i 124.09, node 73.8, pericentre 293.4 degrees, closest 2023.126, period 8.68 years.
- No new downloads beyond the orbit table (under 10 KB). No new packages.
- Motion is skipped under prefers-reduced-motion.
- The mock-up in the scratchpad is a guide to the look; its code is rewritten with tests, not copied unread.

## Review Focus

1. Arriving, then at once choosing somewhere else, or dragging during the landing: no jump, no leftover ground, light or hole. *Task 3, Task 6*
2. Graphics reset (a computer waking): the ground and hole come back. *Task 3*
3. Something the app turns you to sits low and behind a hill: it must be seen. *Task 3*
4. A weak phone: the ground and 200,000 stars must not freeze it; clicking must stay quick. *Task 2, Task 6*
5. Leaving the core for a normal star: the corner returns to 0%, and zoom to its usual limit. *Task 6*

## Files

| File | Change |
|---|---|
| `src/terrain.ts` | New: seeded height, character and boulders, with no graphics code |
| `src/ground.ts` | New: the ground's shapes, shading and light |
| `src/skylight.ts` | New: adds up the sky as drawn |
| `src/orbits.ts` | New: where a star on a measured orbit is at a date |
| `src/core-sky.ts` | New: the core's star set, and bending by the hole |
| `src/black-hole.ts` | New: the disc and gas ring |
| `src/random.ts` | New: the seeded generator, moved from `scripts/galaxy-maths.ts` so both use one |
| `src/render.ts`, `src/main.ts`, `src/observer.ts`, `src/away.ts`, `src/explore.ts`, `src/loader.ts`, `src/places.ts`, `scripts/objects.ts` | Joined up |
| `public/core.json` | New: the orbit table, with its source |
| `index.html`, `README.md`, `public/cards/`, tests | Words, pictures, checks |

---

### Task 1: The shape of the land

**Files:** Create `src/random.ts`, `src/terrain.ts`, `tests/terrain.test.ts`; modify `scripts/galaxy-maths.ts`

**Interfaces:** Produces `seeded(text: string): () => number`, moved as it is; `interface Terrain { rock: [number, number, number]; height(x: number, z: number): number; boulders: { x: number; z: number; size: number }[]; skyline(azimuthDegrees: number): number }`; `terrainFor(seed: number): Terrain`. Heights are metres from the ground at your feet; skyline is degrees.

- [ ] **Step 1: Failing tests:** the same seed gives the same heights and boulders; 20 seeds give at least 4 rock colours and differing skylines; `height(0, 0)` is 0; for 200 seeds the skyline never exceeds 5 degrees and no boulder within reach rises above 5 degrees or stands within 3 m; the prepared galaxy files' random sequence is unchanged by the move.
- [ ] **Step 2: Run** `npx vitest run tests/terrain.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `Shape a rocky landscape from a star's number`

### Task 2: Draw it, lit by the sky

**Files:** Create `src/skylight.ts`, `src/ground.ts`, `tests/skylight.test.ts`; modify `src/render.ts`

**Interfaces:** Consumes `terrainFor`. Produces `interface SkyLight { even: Vec3; x: Vec3; y: Vec3; z: Vec3; haze: Vec3 }`; `skylightFrom(samples: Iterable<{ dir: Vec3; colour: Vec3; weight: number }>): SkyLight` in world axes; `class Ground { readonly scene; constructor(seed: number); setLight(l: SkyLight): void; dispose(): void }`; `SkyRenderer.setGround(seed: number): void`.

- [ ] **Step 1: Failing tests:** an even sky lights every slope alike; light from the east is stronger on slopes facing east; light below the horizon is ignored; ten thousand times more light gives a brighter ground that stays under full white; a dark sky still gives more than nothing; the colour of the light is kept.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement**, drawing the ground after the sky with its own depth and camera. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Measure** at 1280 by 800 and 390 by 780: time to make the ground (at most 0.5 s) and time per picture while turning, before and after. If a picture takes over 1.5 times as long, use fewer points and boulders.
- [ ] **Step 6: Commit** `Draw the ground in the light of its sky`

### Task 3: Ground in the app, and landing

**Files:** Modify `src/main.ts`, `src/observer.ts`, `src/render.ts`; test `tests/observer.test.ts`, `tests/browser-check.ts`

**Interfaces:** Produces `landingView(to: View, t: number): View` for t from 0 to 1; `faceDirection` gains a last argument `clear = 0`, the least height in degrees; `SkyRenderer.hiddenByGround(d: Vec3): boolean`, used by picking and markers.

- [ ] **Step 1: Failing tests:** `landingView(to, 1)` equals `to`, `landingView(to, 0)` looks at least 30 degrees higher, and height only falls between; something 2 degrees up with `clear` 6 turns the horizon so that it is seen, or leaves it when both halves are low.
- [ ] **Step 2: Failing browser check** `ground`: two stars give different pictures below the horizon; the same star twice gives the same; Rotate horizon keeps the ground; dragging mid-landing stops it without a jump; choosing another place mid-landing leaves one ground; every landmark still shows its ring; the ground returns after a graphics reset; with reduced motion there is no landing.
- [ ] **Step 3: Run both.** Expected: FAIL. **Step 4: Implement. Step 5: Run,** with all older browser checks. Expected: PASS.
- [ ] **Step 6: Commit** `Land on a world of its own at every star`

### Task 4: Real stars on measured orbits

**Files:** Create `src/orbits.ts`, `public/core.json`, `tests/orbits.test.ts`

**Interfaces:** Produces `interface Orbit { name: string; a: number; e: number; i: number; node: number; peri: number; closest: number; period: number; k: number; hot: boolean }` (a in arcseconds, angles in degrees, dates in years); `placeOn(o: Orbit, year: number, distance: number): Vec3` in astronomical units, axes east, north, away from us.

- [ ] **Step 1: Confirm the table** from the paper itself, not a summary of it: 40 stars, units and reuse terms. Record each source in the file. If the table can't be read in full, keep only confirmed rows and tell Elaine the number.
- [ ] **Step 2: Failing tests:** S301 at 2023.126 is 11.6 (within 0.8) from the hole; S2 at 2018.38 is 120 (within 3); one period later each is back where it was; S2's offset on the sky at a published date matches within 0.005 arcseconds; every row has e under 1 and a positive period.
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement. Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `Place the black hole's own stars from their orbits`

### Task 5: The core's sky

**Files:** Create `src/core-sky.ts`, `tests/core-sky.test.ts`; modify `src/away.ts`, `src/explore.ts`

**Interfaces:** Consumes `placeOn`, `seeded`. Produces `coreStars(orbits: Orbit[], seed: number): AwaySet` with id `core/s301`, positions in parsecs from the Sun and real stars labelled 0; `bend(sky: Sky, hole: Vec3, away: number): Sky`; `holeRadius(away: number): number` and `bendRadius(away: number): number`, in radians; `coreGlow(): Float32Array`. `shareText` says "over 99%" for a share above 0.99 and under 1.

- [ ] **Step 1: Failing tests:** same seed, same stars; the mass in shells at 0.01, 0.1 and 1 pc follows the measured crowding within 10%; no simulated bright giant within 0.3 pc; exactly the table's stars are labelled real; the share is over 0.99 and the words are "Simulated stars: over 99%"; `holeRadius(11.6)` is 0.0190 within 1%; a star far from the hole moves by under a hundredth of a degree at 90 degrees; one almost behind it appears twice, on opposite sides and `bendRadius` out; no star is drawn inside the disc; it takes under a second.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `Fill the sky at the galactic core`

### Task 6: Stand beside the black hole

**Files:** Create `src/black-hole.ts`; modify `src/main.ts`, `src/render.ts`, `src/loader.ts`, `src/places.ts`, `scripts/objects.ts`, `src/explore.ts`; test `tests/explore.test.ts`, `tests/places.test.ts`, `tests/browser-check.ts`

**Interfaces:** Consumes everything above. Produces a landmark `core` in group `wonders`, named "Beside the black hole"; `StarStore.core(): Promise<Orbit[]>`; `SkyRenderer.setHole(hole: { dir: Vec3; radius: number } | null): void`.

- [ ] **Step 1: Failing unit tests:** the status words from the spec; a real star reads "Real star, on a measured orbit" and a simulated one "Simulated star"; neither can be visited; there is no edge-of-map marker.
- [ ] **Step 2: Failing browser check** `core`: from the Sun and from another galaxy you arrive facing the hole; the corner says over 99%; the middle of the hole is black and the gas is not; clicking the hole opens its note; a click answers in under 0.2 s; zoom goes closer than elsewhere; leaving returns 0% and the usual zoom, with no hole or glow left; if `core.json` fails you stay put with "Try again".
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement. Step 5: Run,** with all older checks. Expected: PASS.
- [ ] **Step 6: Commit** `Stand beside our galaxy's black hole`

### Task 7: Words, pictures and final checks

**Files:** Modify `index.html`, `README.md`, `scripts/make-cards.ts`, `public/cards/`, the design documents

- [ ] **Step 1: Words.** About and README: the ground is imagined; what is real at the core; the gas shines in radio waves; the one exception; every new source.
- [ ] **Step 2: Pictures.** The card for the core. Retake the others only if the ground shows in them; look at each.
- [ ] **Step 3: Look** at ten places at 1280 by 800, 390 by 780 and 568 by 320.
- [ ] **Step 4: Run** `npx tsc --noEmit`, `npx vitest run`, `npm run build`, and every browser check twice, in parts. Expected: all pass both times. Opening the app may take at most half a second longer than v4.0.
- [ ] **Step 5: Commit** `Explain the ground and the galactic core`

## After the last task

- One fresh review of the whole branch, then fix what matters.
- Ask Elaine to try it before anything is merged or pushed. Tag `v5.0` after approval.
