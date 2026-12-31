# Stage 5: the galactic core, and ground to stand on

Status: look approved by Elaine from the mock-up, 2026-12-31. The written details below await approval.

Part of [See the Sky: design](2026-12-28-see-the-sky-design.md). **[Elaine]** = decided by Elaine. **[call]** = proposed by Claude, open to correction. The [mock-up](https://claude.ai/artifact/QJ2FjyJsr66PihJegETc56) shows the look and is private to Elaine.

## Intent

Make arriving somewhere feel like travelling, and let you stand beside our galaxy's black hole under the most crowded sky there is. **[Elaine]**

## The ground

- Every sky has a rocky landscape in place of the black surface. Each star has its own: hills, craters, boulders and rock colour. It is the same on every visit. **[Elaine]**
- It is drawn from the star's own number, so nothing is downloaded. The mock-up took 0.1 to 0.2 seconds on Elaine's PC.
- It is lit by the sky above it, in the sky's colours: dim under ordinary stars, bright at the core. The light is lifted as an eye would adapt, so it never goes fully black. **[call]**
- Hills reach about 5 degrees up at most, so they hide little. A star behind a hill can't be clicked. When the app turns you to something, it must not be hidden by a hill. **[call]**
- The ground darkens towards your feet, so the name and buttons stay readable. **[call]**
- "Rotate horizon" shows the other half of the sky over the same ground. **[call]**
- The corner says "The ground is imagined." About explains it. **[call]**
- **Landing:** on arrival, the view comes down from the sky and settles on the horizon in about two and a half seconds. Touching anything stops it. It is skipped for anyone whose device asks for less motion. **[call]**

## The core

- A new line under Wonders: **"Beside the black hole"**. "Our galaxy's black hole", which turns you to look towards it, stays. **[call]**
- **Where you stand:** by S301, a real star, at its closest to the black hole in early 2023: about 12 times the Earth-Sun distance. Its orbit was published in Nature in 2026. This replaces S4714 in the mock-up, which came as close but was much less certain. **[call]**
- **The hole:** a black disc about 2 degrees across, four times the width of our Moon. Its size follows from its measured mass and distance.
- **Bent light:** stars behind the hole are moved, doubled and brightened as gravity would. It looks like stars bunching round the hole, not a clear ring.
- **The ring of hot gas:** drawn, with no switch. The gas is real, but it shines mostly in radio waves, so the app says an eye would not see it like this. **[Elaine: keep it]**
- **Zoom** goes closer here than elsewhere, and choosing the place faces the hole. **[call]**
- Clicking the hole opens a note with its mass, distance and sources.

### Its stars

| Part | Status |
|---|---|
| The 40 stars with measured orbits round the hole | Real, placed where their orbits put them in early 2023 |
| How crowded the stars are, and how that falls away | Measured, from infrared surveys |
| Every other star | Simulated, from that crowding and the mixture of stars near the Sun. Bright giants are left out close in, where surveys find few |
| The glow behind them | The simulated light of stars too faint to draw one by one |
| The ground | Imagined |

- This is **the one exception to the 50% limit. [Elaine]** The limit, and the test that enforces it, stay for every other place.
- The corner reads **"Simulated stars: over 99%"**, with "Only the brightest 40 or so close to the black hole are real" beneath it. Rounding up would say 100%, which is wrong. **[call]**
- The status line reads "Mostly simulated sky. The ground is imagined."
- Only about 200,000 of the brightest stars are drawn one by one. The sky there is bright enough that eyes would not adapt to the dark, so faint stars become glow. **[call]**
- Clicking a star says "Real star, on a measured orbit" or "Simulated star". Stars here can't be travelled to.
- Same place, same sky, every time.

## Not included

- Moving stars or orbits, weather, daylight, a visible sun or moons
- Several kinds of world (ice, lava, sand)
- Walking about on the ground
- Hosting

**It has failed if** the ground hides the sky or makes it slow, if the core could be taken for a measured sky, or if any other place gains a simulated star.

## Approaches

| Ground | Trade-off | Outcome |
|---|---|---|
| The same plain everywhere | Simplest, but every world looks alike | Rejected |
| **A different rocky world for each star** | A little more work | **Picked [Elaine]** |
| Several kinds of world | Looks as if we know what those planets are like | Rejected |

| Core | Trade-off | Outcome |
|---|---|---|
| Real stars only | Honest but nearly empty, the opposite of the truth | Rejected |
| A prepared file, as for other galaxies | About 6 MB to download for stars that are nearly all simulated | Rejected |
| **Made in the browser from the measured crowding** | Must be the same every time, so it is seeded | **Picked [call]** |

## How we know it is right

- The ground is the same for the same star, differs between stars, never blocks the view at your feet, and never rises above its limit.
- Opening the app takes no longer than before by more than half a second, and looking around stays smooth on a phone-sized screen.
- S301 is about 11.6 Earth-Sun distances from the hole at its closest, from its published orbit.
- S2's place at a known date matches its published position.
- Counting the simulated stars in shells round the hole gives the measured crowding.
- Every Milky Way sky still reads 0%, and every place in another galaxy is still at or under 50%.
- The hole's size and the bending match the textbook formulas.

## Sources

- S301: K. Abd El Dayem and others (2026), arXiv 2607.12664. Two mirror-image orbits fit equally well; the first is used.
- Mass (4.297 million Suns) and distance (8,277 parsecs): GRAVITY Collaboration (2022), arXiv 2112.07478.
- Orbits of 40 stars: S. Gillessen and others (2017), arXiv 1611.09144.
- Crowding: 26 million Suns' mass per cubic parsec at 0.01 parsecs, falling as distance to the power -1.13, more steeply beyond about 3 parsecs: R. Schödel and others (2018), arXiv 1701.03817.
- Missing giants within 0.3 parsecs: E. Gallego-Cano and others (2018), arXiv 1701.03816.

## To confirm first

- The orbit table of the 40 stars has to be read from the paper itself, and its reuse terms checked. If it can't be had, only the stars whose published orbits can be confirmed are used, and the wording changes to match.
