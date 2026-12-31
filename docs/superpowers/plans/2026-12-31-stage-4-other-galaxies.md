# Stage 4: Other Galaxies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand by a real star in the Magellanic Clouds, Triangulum or Andromeda, under a sky that is at most 50% simulated and says so, and look towards our own black hole.

**Architecture:** Scripts fetch the recorded stars around each place, give each a depth, add the missing faint stars, and write one small file per place holding only what can be seen from there, plus a finished glow picture. The app loads those two files instead of star blocks and passes them through the existing sky calculation and drawing. Every star carries a real-or-simulated flag, from script to click panel.

**Tech Stack:** As stage 3 (TypeScript, Vite, Three.js, Vitest, playwright-core). No new packages.

**Spec:** `docs/superpowers/specs/2026-12-31-stage-4-other-galaxies-design.md`, under `docs/superpowers/specs/2026-12-28-see-the-sky-design.md`

## Decisions made while planning

| Question | Decision | Why |
|---|---|---|
| What a place file holds | Only stars at magnitude 6.5 or brighter from its standing star | Nobody can stand anywhere else, so nothing else is needed. Thousands of stars, not millions |
| How much to fetch | Per magnitude slice, a circle as wide as the slice's brightest star can be seen | A star of absolute magnitude 0 shows to 200 pc, magnitude -5 to 2,000 pc. Keeps downloads small |
| How many stars to simulate | Per quarter-magnitude: the number expected, less the number recorded | Measures what is missing directly, without completeness tables |
| Number expected | The mix of stars near the Sun, scaled to match the recorded stars 1 to 2 magnitudes brighter than where the list starts to run out | Anchors on stars the survey surely caught |
| What a simulated star is like | A copy of the true brightness and colour of a random real star near the Sun | No invented kinds of star |
| Andromeda's list | PHAST (southern disc) only | On 2026-12-31 PHAST and PHATTER files answered at once; PHAT gave errors and Data Lab timed out. No loss: one good place is enough |
| Bright stars beyond the Hubble pictures | The Local Group Galaxies Survey (Massey and others), if its terms allow | Hubble covers part of each galaxy, but supergiants are seen from thousands of parsecs |
| Glow | Finished picture per place, 720 by 360, made by a script | Stage 3 rejected this only because any star could be visited |
| Glow of Triangulum and Andromeda | From each galaxy's published light profile, not star by star | Hubble covers only part of them. **Differs from the design's table;** the click panel and About page say so |
| Milky Way from the Clouds | Painted into the glow picture from the model | It is tens of degrees wide, so a plain oval would look poor |
| Milky Way from Triangulum and Andromeda | A soft patch, like Andromeda from here | It is a few degrees wide, finer than the glow picture shows |
| Dust inside the other galaxies | One average value per galaxy, taken out of the brightness | No 3D dust map exists. Stated in the notes |

## Global Constraints

- At most **50%** simulated stars at every place offered. Counted from the flags in the finished file, never typed in. Over it, the place is left out; with no place left, the galaxy is dropped and Elaine is told.
- The percentage is the share of stars visible from here (magnitude 6.5 or brighter, whole sky) that no telescope recorded.
- Milky Way skies still read `Simulated stars: 0%`, and no file they load changes.
- Text exactly:
  - Corner: `Simulated stars: N%`, then `The other M% are real, at estimated depths.` N is rounded up, so it never flatters; M is 100 - N.
  - Status: `Partly simulated sky, with its glow and colours turned up.`
  - Click panel: `Real star, estimated depth` or `Simulated star`.
  - Arrival note ends: `The stars are placed at estimated depths, so their patterns are not the true ones.`
  - Black hole: name `Our galaxy's black hole`; note `The giant black hole at the centre of our galaxy is this way, about 26,700 light-years from Earth. It is too far away to see, and gives off no light.`
- Glow 1.5 times measured, faint patches 3 times, colour strength 2.1, as now.
- 5 MB at most per place, loaded only on travelling there. Opening the app costs at most 0.1 MB more.
- The same input gives byte-identical files: all chance comes from one seeded generator, seeded by place id.
- Raw and prepared star data stay out of git. The running app contacts no outside service. Fetch scripts send no personal details.
- If an archive refuses (403) or is busy, wait and retry the same way; never disguise the client.
- Every number about a galaxy records its source. Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A place file fails or is cut off: you stay where you were, with "Try again". *Task 6*
2. Leaving a galaxy by search, Places or "Face the Sun", or changing your mind mid-trip: no glow, patch or percentage from the last place is left behind. *Task 6*
3. Clicking a star in another galaxy: no "Go to this star", and no Milky Way words such as "beyond the edge of the map". *Task 6*
4. Choosing the black hole while standing in another galaxy: home first, then the ring. *Task 7*
5. Milky Way stars in front of a galaxy counted as its own supergiants, making false brilliant stars. *Task 3*

## Files

| File | Change |
|---|---|
| `scripts/galaxies.ts` | New: the galaxies, their published shapes and the places, with sources |
| `scripts/galaxy-maths.ts` | New: seeded random numbers, tilted disc, depths |
| `scripts/star-mix.ts` | New: mix of stars near the Sun; filling in what is missing |
| `scripts/fetch-galaxies.ts` | New: Gaia circles, Hubble files, bright-star survey |
| `scripts/fits.ts` | New: reads chosen columns of a FITS table as a stream |
| `scripts/galaxy-glow.ts` | New: glow picture and Milky Way model |
| `scripts/build-galaxies.ts` | New: writes `public/data/away/` |
| `src/away.ts` | New: types and place file format |
| `src/loader.ts`, `src/explore.ts`, `src/main.ts`, `src/objects.ts` | Loading, labels, travelling |
| `src/places.ts`, `src/style.css` | Galaxies group, its map, the black hole |
| `package.json` | `data:galaxies` |
| `index.html`, `README.md`, `scripts/make-cards.ts` | Words, credits, pictures |

---

### Task 1: Galaxy shapes and depths

**Files:** Create `scripts/galaxies.ts`, `scripts/galaxy-maths.ts`, `tests/galaxy-maths.test.ts`

**Interfaces:**
- Produces:
  - `interface GalaxyShape { id: 'lmc'|'smc'|'m33'|'m31'; name: string; ra: number; dec: number; distance: number; tilt: number; lineOfNodes: number; nearSide: number; thickness: number; dimming: number; sources: string[] }` (degrees, parsecs, V magnitudes; `nearSide` is the position angle of the nearer edge; `thickness` is an exponential scale height)
  - `interface AwayPlace { id: string; galaxy: GalaxyShape['id']; name: string; text: string; note: string; ra: number; dec: number }`
  - `GALAXIES: GalaxyShape[]`, `PLACES: AwayPlace[]`
  - `seeded(text: string): () => number`
  - `planeDistance(g: GalaxyShape, ra: number, dec: number): number`
  - `depthOf(g: GalaxyShape, ra: number, dec: number, random: () => number): number` (parsecs from the Sun)

- [ ] **Step 1: Look up and record the shapes.** Start from: LMC tilt 25.3, line of nodes 142.3 (red clump, arXiv 2512.04200); Andromeda scale height 770 pc (PHAT XX, arXiv 2304.08613); distances already in `scripts/objects.ts`. Find cited values for the rest. The SMC is not a disc: use a published depth spread along the line of sight, with tilt 0.
- [ ] **Step 2: Write failing tests**

```ts
test('the same seed gives the same numbers', () => {
  const [a, b] = [seeded('lmc-bar'), seeded('lmc-bar')];
  expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  expect(seeded('smc')()).not.toBe(seeded('lmc-bar')());
});
test('the disc is at the published distance in the middle, and nearer on its near side', () => {
  for (const g of GALAXIES) expect(planeDistance(g, g.ra, g.dec)).toBeCloseTo(g.distance, 3);
  const lmc = GALAXIES[0];
  const at = (angle: number) => planeDistance(lmc, lmc.ra + 2 * Math.sin(angle * DEG) / Math.cos(lmc.dec * DEG), lmc.dec + 2 * Math.cos(angle * DEG));
  expect(at(lmc.nearSide)).toBeLessThan(lmc.distance);
  expect(at(lmc.nearSide + 180)).toBeGreaterThan(lmc.distance);
});
test('depths scatter by the published thickness', () => {
  // The mean distance from an exponential disc's middle plane is its scale height.
  const lmc = GALAXIES[0];
  const random = seeded('test');
  const off = Array.from({ length: 20000 }, () => Math.abs(depthOf(lmc, lmc.ra, lmc.dec, random) - lmc.distance) * Math.cos(lmc.tilt * DEG));
  expect(off.reduce((a, b) => a + b) / off.length / lmc.thickness).toBeCloseTo(1, 1);
});
```

- [ ] **Step 3: Run** `npx vitest run tests/galaxy-maths.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement.** `planeDistance` meets the line of sight with the tilted plane. `depthOf` adds a two-sided exponential offset of `thickness / cos(tilt)`.
- [ ] **Step 5: Run again.** Expected: PASS.
- [ ] **Step 6: Commit** `Describe the shapes of four nearby galaxies`

### Task 2: The mix of stars, and filling in what is missing

**Files:** Create `scripts/star-mix.ts`, `tests/star-mix.test.ts`

**Interfaces:**
- Produces:
  - `interface Mix { /** Stars per cubic parsec in each quarter-magnitude, from FIRST_MAG. */ density: Float64Array; /** Real stars to copy, per bin. */ examples: { absMag: number; colourIndex: number }[][] }`
  - `mixNearSun(blocks: Iterable<Block>): Mix` (bins from absolute magnitude -8 to 13; volume 1,000 pc for stars brighter than 0, 300 pc for 0 to 3, 50 pc fainter)
  - `missing(recorded: number[], areas: number[], mix: Mix): number[]`: expected less recorded in each bin, never below 0
  - `turnover(recorded: number[], areas: number[]): number`: the bin where recorded stars per area stop rising
  - `reachOf(absMag: number): number`: parsecs at which it is magnitude 6.5

- [ ] **Step 1: Write failing tests**

```ts
test('nothing is missing where the list is complete', () => {
  expect(missing(complete, areas, mix).reduce((a, b) => a + b)).toBeLessThan(0.05 * total(complete));
});
test('a list cut at a brightness gets back about what it lost', () => {
  const cut = complete.map((n, bin) => (magOf(bin) > 1 ? 0 : n));
  const [added, lost] = [total(missing(cut, areas, mix)), total(complete) - total(cut)];
  expect(added / lost).toBeGreaterThan(0.75);
  expect(added / lost).toBeLessThan(1.25);
});
test('there are never fewer than no stars to add', () => {
  expect(Math.min(...missing(complete.map((n) => 3 * n), areas, mix))).toBeGreaterThanOrEqual(0);
});
test('a star of magnitude 0 shows to 200 parsecs', () => expect(reachOf(0)).toBeCloseTo(199.5, 0));
```

`complete` is a list made by `seeded` draws from a small hand-written mix.

- [ ] **Step 2: Run** `npx vitest run tests/star-mix.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, with bins below the anchor left as recorded.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Try it on the real sky near the Sun.** Take real stars around three Milky Way places from `public/data/blocks`, hide everything fainter than absolute magnitude 1, refill, and compare counts visible at 6.5. Expected: within 25% at each. If not, record the figures and correct the method before going on.
- [ ] **Step 6: Commit** `Work out how many faint stars a survey missed`

### Task 3: Fetch the Clouds and measure the real shares

**Files:** Create `scripts/fetch-galaxies.ts`, `tests/fetch-galaxies.test.ts`; modify `scripts/fetch-gaia.ts` (export `runJob`), `package.json`

**Interfaces:**
- Consumes: Tasks 1, 2; `runJob(query: string): Promise<string>`
- Produces:
  - `interface Recorded { ra: number; dec: number; absMag: number; colourIndex: number; id: string }` (absMag at the middle distance, `dimming` removed)
  - `circleQueries(g: GalaxyShape, p: AwayPlace): { name: string; query: string }[]`
  - `belongs(row: GaiaRow, g: GalaxyShape): boolean`
  - `recordedAround(p: AwayPlace): Promise<Recorded[]>`
  - raw files in `data/raw/galaxies/<place>/`

- [ ] **Step 1: Write failing tests:** circles grow with brightness and never fall short of `reachOf`; every query asks for fewer than the 50,000-row cap or is split; `belongs` refuses a star with parallax over 5 times its error, or with motion further from the galaxy's published motion than 3 times its error plus the galaxy's own spread; `belongs` keeps a faint star whose errors are too large to tell.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** One-magnitude slices from G 8 to 21. Reuse stage 2's checks: header, cut-off file, row cap. Finished files are not fetched again. Two requests at once.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Fetch** three candidate places in the LMC (near the Tarantula, in the bar, in the quiet disc) and two in the SMC: `npm run data:galaxies`. Run in the background.
- [ ] **Step 6: Measure.** Print for each place: stars visible, share simulated, brightest ten stars. Look up the brightest ten by position. Expected: each is a known member, not a Milky Way star.
- [ ] **Step 7: GATE.** Keep places at 50% or under. If either Cloud has none, stop and tell Elaine.
- [ ] **Step 8: Commit** `Fetch recorded stars around places in the Magellanic Clouds`

### Task 4: Place files

**Files:** Create `src/away.ts`, `scripts/build-galaxies.ts`, `tests/away.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3; `encodeBlock` as a pattern
- Produces:
  - `interface AwaySet extends StarSet { simulated: Uint8Array }`, id `away/<place>`; row 0 is the standing star
  - `encodeAway(s: AwaySet, origin: Vec3): ArrayBuffer`, `decodeAway(id: string, buf: ArrayBuffer): AwaySet` (positions stored from the standing star as 32-bit numbers, so nothing is lost at 800,000 pc)
  - `interface Away { galaxies: { id: string; name: string; pos: Vec3; text: string }[]; places: { id: string; galaxy: string; name: string; text: string; note: string; star: Star; number: string; simulated: number }[]; milkyWay: Patch }` in `public/data/away/index.json`
  - `simulatedShare(sky: Sky): number` (0 to 1; sets without `simulated` count as real)

- [ ] **Step 1: Write failing tests**

```ts
test('survives being saved, flags included', () => { /* positions within 0.001 pc at 800,000 pc; flags identical */ });
test('a damaged file is refused', () => expect(() => decodeAway('away/x', buf.slice(0, -1))).toThrow('damaged'));
test('counts only simulated stars that can be seen', () => expect(simulatedShare(sky)).toBeCloseTo(0.25)); // 1 of 4 visible; a fifth, simulated, is too faint
test('a Milky Way sky is 0% simulated', () => expect(simulatedShare(earthSky)).toBe(0));
```

And over the built files, skipped if they are absent: every place is at or under 0.5 through `computeSky` and `simulatedShare`; `index.json` agrees; row 0 is real; building twice gives identical bytes; each recorded star's direction from the Sun matches its survey position within 0.1 arcseconds.

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** The standing star is the recorded star nearest the place's position with absolute magnitude -2 to 2. Real stars get a depth, then their brightness is corrected to it. Simulated stars get positions spread evenly over their bin's circle and depths from the same `depthOf`. The build throws if a place is over 0.5.
- [ ] **Step 4: Build and run all tests.** Expected: PASS.
- [ ] **Step 5: Commit** `Prepare the skies of the Magellanic Clouds`

### Task 5: Glow, and the Milky Way from outside

**Files:** Create `scripts/galaxy-glow.ts`, `tests/galaxy-glow.test.ts`; modify `scripts/fetch-galaxies.ts`, `scripts/build-galaxies.ts`, `scripts/galaxies.ts`

**Interfaces:**
- Consumes: `spread`, `tintOf`, `MAP_WIDTH`, `MAP_HEIGHT` from `src/glow.ts`
- Produces:
  - `interface Lamp { pos: Vec3; light: number; colourIndex: number }`
  - `lampMap(lamps: Lamp[], place: Vec3): Float32Array` (same units and layout as `glowMap`)
  - `cloudLamps(g: GalaxyShape): Lamp[]`, `discLamps(g: GalaxyShape): Lamp[]`, `milkyWayLamps(): Lamp[]`
  - `public/data/away/<place>.glow.bin`, gzip, half-precision

- [ ] **Step 1: Gather sources.** Milky Way: disc scale length 2.6 kpc and height 0.3 kpc (Bland-Hawthorn and Gerhard 2016), bar at 27 degrees, arms from Reid and others (2019), and a cited total brightness. The Clouds' light: Gaia flux added up by sky cell in the archive. Triangulum and Andromeda: cited total brightness and light profile.
- [ ] **Step 2: Write failing tests:** total light in the map equals the lamps' light by distance within 1%; `milkyWayLamps` add up to the cited brightness; from the LMC the Milky Way's middle is in the direction of the galactic centre within 1 degree, and its width at half brightness matches the scale length and tilt within 15%; stars drawn one by one are not also in the glow.
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement. Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Look.** Make pictures of the Milky Way from both Clouds. Expected: a broad tilted spiral. If the arms don't show at the map's half-degree detail, give that part of the sky its own finer picture. The design says stage 4 fails if this view isn't worth the trip.
- [ ] **Step 7: Commit** `Draw the Milky Way from outside, and the Clouds' own glow`

### Task 6: Travelling there

**Files:** Modify `src/loader.ts`, `src/explore.ts`, `src/main.ts`, `src/objects.ts`, `index.html`; tests `tests/loader.test.ts`, `tests/explore.test.ts`, `tests/browser-check.ts`

**Interfaces:**
- Consumes: Task 4's `Away`, `AwaySet`, `simulatedShare`
- Produces:
  - `StarStore.away(): Promise<Away>`; `StarStore.awaySky(place: string, signal: AbortSignal): Promise<{ stars: AwaySet; glow: Float32Array }>`
  - `isAway(ref: StarRef): boolean`
  - `Refusal` gains `'other-galaxy'`
  - `simulatedText(sky: Sky): { headline: string; rest: string | null }`
  - `visitAway(place: Away['places'][number]): Promise<void>` in `main.ts`

- [ ] **Step 1: Write failing tests:** 0% gives `Simulated stars: 0%` and no second line; a share of 0.231 gives `Simulated stars: 24%` and `The other 76% are real, at estimated depths.`; `statusText` for an away star gives the exact status and no edge, distance-uncertainty or "left out" notes; `edgeDirection` is not used for away stars; `describe` gives each exact label; `canVisit` refuses with `'other-galaxy'`; `awaySky` rejects if either file fails.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Stars and glow arrive together, before the old sky is replaced. In another galaxy, only patches of kind `galaxy` are drawn, never the one you are in, and `milkyWay` is added. An `'other-galaxy'` refusal shows no button and no message.
- [ ] **Step 4: Add browser checks** `otherGalaxy` (arrive in the LMC; corner, status, a real star, a simulated star and the Milky Way each say the right thing; no "Go to this star"), `awayAndBack` (LMC, then Sun, then LMC and Sirius in quick succession: ends at 0%, "Measured sky", the glow of Sirius), `awayBroken` (each file missing or cut short: still at the last place, "Try again" works).
- [ ] **Step 5: Run** all unit tests and browser checks. Expected: PASS.
- [ ] **Step 6: Commit** `Travel to the Magellanic Clouds`

### Task 7: Galaxies in Places, and the black hole

**Files:** Modify `src/places.ts`, `src/style.css`, `src/objects.ts`, `src/main.ts`, `scripts/objects.ts`, `scripts/build-objects.ts`; tests `tests/places.test.ts`, `tests/browser-check.ts`

**Interfaces:**
- Consumes: `Away`, `visitAway`
- Produces: `Group` gains `'galaxies'`; `localPoint(p: Vec3): { x: number; y: number }` (seen from above our Galaxy, square-root scale, 1 at 1,000,000 pc); `Landmark.star` may be `null`, meaning "stay where you are"

- [ ] **Step 1: Write failing tests:** `localPoint` puts the Milky Way in the middle and Andromeda and Triangulum apart near the rim; the black hole's direction from the Sun is within 0.01 degrees of right ascension 266.417, declination -29.008.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Each line gives the place's name, galaxy, distance and `N% simulated`. "Coming later" goes. The black hole uses the measured distance from the GRAVITY Collaboration (2019), 8,178 pc; check that against the note's wording. A distance to the black hole from where you stand is shown as for other landmarks.
- [ ] **Step 4: Extend browser checks** `places` and `landmarks`: five groups fit at every size already tested, no names overlap, keyboard alone is enough; the black hole from Earth and from Deneb shows ring and note at 0% without moving you; from the LMC it takes you to the Sun first. Replace the "Coming later" check.
- [ ] **Step 5: Run** everything. Expected: PASS. Look at pictures of the new map at 1280 by 800, 390 by 780 and 568 by 320.
- [ ] **Step 6: Commit** `Add galaxies and the black hole to Places`

### Task 8: Triangulum and Andromeda

**Files:** Create `scripts/fits.ts`, `tests/fits.test.ts`; modify `scripts/fetch-galaxies.ts`, `scripts/galaxies.ts`, `scripts/build-galaxies.ts`

**Interfaces:**
- Produces: `readTable(chunks: AsyncIterable<Uint8Array>, columns: string[], each: (row: number[]) => void): Promise<number>`; `hubbleToV(f475w: number, f814w: number): { v: number; bv: number }`

- [ ] **Step 1: Check first.** Reuse terms for PHATTER (listed as CC BY 4.0), PHAST and the bright-star survey; size of each file needed (one PHATTER part is 782 MB, one PHAST part 580 MB); free disk space. If the total passes 10 GB, tell Elaine before fetching.
- [ ] **Step 2: Write failing tests:** `readTable` on a small hand-made table split at awkward points, for 32- and 64-bit numbers; it throws on a missing column or a file cut short; `hubbleToV` matches worked examples from its published source within 0.05 magnitudes.
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement. Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Fetch** in the background, keeping only the needed columns and good detections (the survey's own quality cuts). Candidates: near the star cloud NGC 604 and in the quiet disc for Triangulum; near NGC 206 and in the outer disc for Andromeda. Each must lie inside one Hubble part, at least 100 arcseconds from its rim.
- [ ] **Step 7: Measure and GATE,** as Task 3 Steps 6 and 7.
- [ ] **Step 8: Build and run** everything, including browser arrival at each new place. Expected: PASS.
- [ ] **Step 9: Commit** `Add Triangulum and Andromeda`

### Task 9: Words, pictures and final checks

**Files:** Modify `index.html`, `README.md`, `scripts/make-cards.ts`, `tests/browser-check.ts`, `public/cards/`, the design document

- [ ] **Step 1: Write the words.** About and README: what is real, estimated and simulated in other galaxies; the 50% limit; no dust map there; the Milky Way from a model; every new credit. Change "Nothing is simulated" wherever it is no longer true.
- [ ] **Step 2: Take pictures** for the new lines: `npm run cards`. Look at each one.
- [ ] **Step 3: Check sizes.** Opening the app: at most 0.1 MB more than now. Each place: 5 MB at most.
- [ ] **Step 4: Look at every place** at 1280 by 800 and 390 by 780, after the glow has faded in.
- [ ] **Step 5: Run** `npx tsc --noEmit`, `npx vitest run`, `npm run build`, `npm run check` twice. Expected: all pass both times.
- [ ] **Step 6: Update the design** with the measured shares in place of the estimates.
- [ ] **Step 7: Commit** `Explain what is real in other galaxies`

## After the last task

- One fresh review of the whole branch, then fix what matters.
- Ask Elaine to try it before anything is merged or pushed. Tag `v4.0` after approval.
