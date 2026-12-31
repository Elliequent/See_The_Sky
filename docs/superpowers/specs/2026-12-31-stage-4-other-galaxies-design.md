# Stage 4: other galaxies

Status: approved by Elaine 2026-12-31

Part of [See the Sky: design](2026-12-28-see-the-sky-design.md). **[Elaine]** = decided by Elaine. **[call]** = proposed by Claude, open to correction.

## Intent

Stand inside another galaxy and look back at ours. The sky should feel grand, and it must never be unclear which parts of it are real.

## The limit

- Only local galaxies. A sky may have **at most 50% simulated stars**. **[Elaine, 2026-12-31; first 60%]**
- The percentage is the share of stars visible from here (magnitude 6.5 or brighter, whole sky) that no telescope has recorded. **[call]**
- Real stars whose depth is estimated do not count towards the 50%, but the screen always gives their share too. **[call]**
- The limit is checked for every place offered. A place over it is left out, and a galaxy with no place under it is left out. **[call]**

## Which galaxies [call]

To stay under 50%, a survey must have recorded stars down to about 60 times the Sun's brightness (absolute magnitude about 0.3). That comes from the 8,714 catalogued stars visible from Earth. The shares below are counted from the finished files, and rounded up as on screen.

| Galaxy | Light-years | Star list | Simulated |
|---|---|---|---|
| Large Magellanic Cloud | 160,000 | Gaia DR4 | 5% by the Tarantula, 12% in the bar, 13% in the disc |
| Small Magellanic Cloud | 200,000 | Gaia DR4 | 9% in the middle, 7% by the nursery |
| Triangulum | 2.7 million | Gaia DR4 and Hubble PHATTER | 21% by the star cloud, 22% in the southern disc |
| Andromeda | 2.5 million | Gaia DR4 and Hubble PHAST | 16% by the star cloud, 14% near the rim. Its crowded centre is not offered |

Beyond these, detailed surveys mostly cover small patches of small galaxies.

## What you will see

- **Getting there:** Places gains a fifth group, Galaxies, with one to three places in each. The map beside it changes to show our Galaxy and the four others around it. **[call]**
- **Where you stand:** by a real recorded star, as everywhere else. Only the listed places can be visited; clicking a star there shows its details but has no "Go to this star" button. **[call]**
- **The sky:** the galaxy's own glow all around you, turned up 1.5 times like the Milky Way's, with the other galaxies as soft patches. From the Magellanic Clouds the Milky Way is a huge spiral across the sky. **[call]**
- **Corner readout:** "Simulated stars: N%", with "The other M% are real, at estimated depths" beneath it.
- **Status line:** "Partly simulated sky". It stays on screen throughout.
- **Clicking a star** says "Real star, estimated depth" or "Simulated star". The Milky Way as seen from outside says it is drawn from a published model.
- **Same place, same sky,** every time.
- **Home:** "Face the Sun" turns you towards the Milky Way, and choosing the Sun takes you back.

## What is real

| Part | Status |
|---|---|
| Which bright stars exist, and their brightness and colour | Real |
| Where each star is, as seen from Earth | Real |
| How deep each star sits in its galaxy | Estimated from the galaxy's published shape and tilt |
| Stars too faint to be recorded | Simulated from the mix of stars near the Sun, scaled to the number of recorded stars there **[call]** |
| The galaxy's glow | Magellanic Clouds: from the starlight Gaia recorded. Triangulum and Andromeda: drawn from published measurements of their light, because Hubble covers only part of each **[call, changed while planning]** |
| The Milky Way from outside | Drawn from a published model of its shape |

Because depth is estimated, the patterns of stars in these skies are not the true ones. The app says so on arrival.

## The galactic centre

- You can look towards the black hole, but not visit it. **[call]** A sky there would be well over 90% simulated, because the stars are packed so tightly and hidden by so much dust. That is far past the 50% limit.
- In Places, under Wonders, "Coming later" becomes **"Our galaxy's black hole"**, which can be chosen.
- Choosing it keeps you by your current star, if that star is in the Milky Way. From another galaxy, it takes you home to the Sun first. The view turns to the true direction of Sagittarius A*, with a ring and note as for other landmarks. **[Elaine: a marker saying it is too far to be seen]**
- The note: "The giant black hole at the centre of our galaxy is this way, about 26,700 light-years from Earth. It is too far away to see, and gives off no light." The distance is to be checked against its published source.
- Nothing is simulated, so the corner still reads 0%.
- This replaces the special trip planned earlier. Confirmed by Elaine 2026-12-31.

## Not included

- Visiting any star you like in another galaxy
- Nebulae inside other galaxies
- Galaxies beyond these four
- Hosting

**It has failed if** someone could take a simulated star for a real one, if a sky goes over 50%, or if the Milky Way from outside is not worth the trip.

## Approaches

| Way | Trade-off | Outcome |
|---|---|---|
| Magellanic Clouds only, from Gaia | Quickest, and one source, but leaves out Andromeda | Rejected |
| Simulate everything from models | Any galaxy, but close to 100% invented | Rejected: over the limit |
| **Four galaxies, a few prepared places in each** | Only the stars around each place are needed, so it stays small | **Picked [call]** |

## How it works

- **Data preparation** collects the recorded stars around each place, gives each one a depth, adds the missing faint stars, and writes one file per place. The random numbers have a fixed starting point, so a rebuild gives the same sky.
- **Every star carries a label,** real or simulated, from data preparation through to the click panel. The percentage is counted from those labels, never typed in.
- **Sky calculation and drawing** are reused. A prepared file replaces the block loading used near home.
- **Milky Way files are untouched,** so no simulated star can appear in a Milky Way sky.
- Files load only when you travel: 5 MB at most per place. Opening the app costs almost nothing extra. **[call]**
- If a place fails to load, you stay where you were with "Try again", as now.

## How we know it is right

- Every place is at or under 50%, counted from the finished file by a test.
- Skies near the Sun still read 0%.
- Seen from Earth, a galaxy's recorded stars are where the survey put them.
- The depths match the galaxy's published thickness and tilt.
- Hiding faint stars near the Sun and simulating them again gives about the right number of visible stars.
- The Milky Way has the right size and tilt from each galaxy.
- Every place works on a computer and at phone size.

## Order of work

1. Large Magellanic Cloud, complete, with labels and the Milky Way from outside.
2. Small Magellanic Cloud, using the same method.
3. Triangulum, then Andromeda, from the Hubble lists.

Each step is usable by itself, so a slow download delays only the later ones.

## Confirmed while building

- **The real shares** are in the table above. Every place passed the limit.
- **Downloads:** only the parts of each Hubble file that matter are fetched, about 3 GB in all.
- **Reuse terms:** both Hubble surveys are CC BY 4.0. The Milky Way model and the galaxies' shapes are published measurements, credited in `scripts/galaxies.ts` and `scripts/galaxy-glow.ts`.
