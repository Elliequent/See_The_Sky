# See the Sky: design

Status: approved by Elaine 2026-12-28, with the simulated-star percentage added

Markers: **[Elaine]** = decided by Elaine. **[call]** = proposed by Claude, open to correction.

## Intent

A browser project that shows the night sky as a person would see it from a planet around another star. Pick a star, sit under its sky, look around.

The value is a real sky that makes you say "ooh". It does not have to be strictly realistic: a bit of spectacle is expected. **[Elaine, 2026-12-30]** The general rule, for the whole app: **turn up what is real, never add what isn't**. **[Elaine, 2026-12-30]** Glow and colour may be stronger than the eye would see, but they start from measured stars and objects, and the app says they are turned up.

## Goals

- Stand on a planet around a real catalogued star. Every star is assumed to have one. **[Elaine]**
- Show stars with the right position, brightness and colour for that viewpoint. **[Elaine]**
- Show nebulae and nearby galaxies where the naked eye would see them. **[Elaine]**
- In the Milky Way, use real data only, and make the edge of the data obvious. **[Elaine]**
- Allow visits to other galaxies, clearly labelled as partly simulated and based on real datasets. **[Elaine]**

## Not included

- Camera or long-exposure mode **[Elaine]**
- Visiting arbitrary points in space **[Elaine]**
- Detailed planets, moons, weather, daytime, passage of time **[call]**
- Light-travel time: every star is shown where the catalogue places it **[call]**

**It has failed if** someone mistakes missing or simulated data for a measured sky, or if something that isn't there is added to make the sky prettier.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| Hipparcos only (about 118,000 stars) | Simple, but skies look too empty away from the Sun | Used only as the first stage |
| **Gaia plus Hipparcos** | Real skies much farther out; needs data preparation and loading by area | **Picked [Elaine]** |
| Gaia plus generated stars | Always full skies, but partly invented | Rejected in the Milky Way; allowed, labelled, in other galaxies |

## What the user sees

- A dark, plain horizon under a full sky. Drag to look around, scroll to zoom.
- A search box and a short list of suggested stars, plus "Surprise me".
- Clicking an object shows its name, distance from here, distance from Earth, and data source.
- "Face the Sun" turns the view towards home, and says whether the Sun is visible from here.
- "Rotate horizon" shows the other half of the sky. A planet's tilt is unknown, so the starting orientation is arbitrary but always the same for a given star. **[call]**
- A permanent status line, in one of three states:
  - **Measured sky**
  - **Near the edge of the map**
  - **Partly simulated sky** (other galaxies only)
- A corner readout beside the status line: **"Simulated stars: N%"**. **[Elaine]** It is the share of stars visible from here (magnitude 6.5 or brighter, whole sky) that are fully simulated. Always 0% inside the Milky Way map, where gaps are never filled. In other galaxies, real stars with simulated depth are counted separately: "N% simulated, M% real with estimated depth". **[call]**

The host star is below the horizon. Catalogued companion stars are shown at true brightness.

## Where the edge is

**Visits inside the Milky Way stop at 1,000 parsecs (about 3,260 light-years) from the Sun. [call]**

- Gaia still sees Sun-like stars easily at that distance.
- The chosen dust map reaches 1,250 parsecs, just beyond it.
- Stars beyond the edge still appear in the sky if bright enough. They just can't be visited.

Within 250 parsecs of the edge, the status line changes and a horizon marker shows the outward direction: "Edge of the map: darkness this way may be missing data, not empty space." Searching for a star beyond the edge explains why it can't be visited.

### Known accuracy limit

Gaia measures direction superbly but distance less well, and the error grows with distance: under a parsec at 200 parsecs, but around 20 parsecs at the edge. A Sun-like star is only visible from about 20 parsecs away. So near the edge, bright distant stars are reliable, but **which dim stars appear as close neighbours is only approximate**. The app shows the host star's distance uncertainty and says this plainly.

## Star data

- **Source:** Gaia DR4 (released 2 December 2026). Hipparcos supplies the brightest stars, which Gaia handles poorly. Stars in both are matched so none appears twice.
- **Quality cut:** stars visible from Earth (magnitude 6.5 or brighter) are always kept. Fainter stars need a distance error of 20% or less. Destinations need 20% or less, and the uncertainty is shown. Stars visible from Earth with no usable distance appear only in the Sun's sky. **[Elaine, approved 2026-12-28]**
- **Which stars to keep:** absolute magnitude (true brightness; lower is brighter):

| Distance from the Sun | Keep stars down to |
|---|---|
| 0 to 100 pc | magnitude 13, with a distance error under 5% for those dimmer than 7 **[Elaine, approved 2026-12-28]** |
| 100 to 1,050 pc | magnitude 7 (dimmer than the Sun, which is 4.8) |
| 1,050 to 5,000 pc | magnitude 1 (visible from far away) |

A trial count on a roughly 1-in-1,000 sample of DR4 suggested 15 to 30 million stars in total. The finished map holds **22.6 million stars** in about 410 MB of prepared files. Dim red dwarfs beyond 100 pc are omitted, so a handful of very faint neighbours may be missing there.

**Loading:** stars are split into spatial blocks, grouped by true brightness. For each visit the browser loads only blocks containing stars that could be visible: dim stars from nearby, bright stars from far away. Target: under 20 MB per visit. **[call]** Measured: about 16 MB to open the app, then 11 MB at most for each trip in a sample of 3,100 stars.

**Destinations:** any suitable star can be visited by clicking it. Search covers named stars only, because most Gaia stars have just a number. **[Elaine, approved 2026-12-28]**

## Drawing the sky

- **Brightness:** calculated from true brightness, distance and dust. Cut-off is magnitude 6.5, a very dark site.
- **Colour:** from measured Gaia colour, corrected for dust. Subtle for single stars. The Milky Way glow uses the same star colours, turned up.
- **Dust:** Edenhofer et al. (2024) 3D map, reduced to a small grid. Past its limit, no dust is assumed, and the information panel says so.
- **Milky Way glow:** the summed light of catalogued stars too faint to see individually. It uses a separate low-resolution light map built from all Gaia stars passing the quality cut, including those not kept individually. Left as measured it is dim and patchy, so it is brightened and its colours strengthened. **[Elaine, 2026-12-30]** The status line says so. It is drawn at 3 times the measured light everywhere, as in the mock-up. **[Elaine, 2026-12-30]**
- **Nebulae:** a curated list of about 50 with measured position, size, distance and brightness. Shown as soft patches with no invented detail, in their real colours turned up (glowing gas is pink). **[call]**
- **Galaxies as objects:** Andromeda, Triangulum and both Magellanic Clouds, as soft patches at measured position, size, tilt and brightness.

## Visiting other galaxies

Start with the **Large Magellanic Cloud** and **Andromeda**; the Small Magellanic Cloud and Triangulum can follow the same method. **[call]**

| Part | Source |
|---|---|
| Destination stars | Real catalogued stars (Gaia for the LMC, Hubble PHAT/PHAST for Andromeda) |
| Direction, brightness, colour of bright stars | Measured |
| Depth inside the galaxy | **Simulated**, from the galaxy's published shape and tilt |
| Stars too faint to be catalogued | **Simulated**, from the measured mix of stars in that region |
| Milky Way seen from outside | **Simulated**, from published models of its shape |

The label stays on screen throughout, and clicking a star says whether it is measured, measured with simulated depth, or fully simulated. The same destination always produces the same sky.

## How it is made [call]

- TypeScript, Vite and Three.js (WebGL), with custom shaders for stars. No server; the output is static files.
- Data preparation: separate Node scripts that download, filter and write compact binary files. Node is already installed; Python is not.
- Four separate parts: data preparation, sky calculation (pure functions, no graphics), rendering, and interface.
- The project folder becomes a git repository, with raw and prepared star data kept out of it.
- Runs locally first. Public hosting is a later decision because of the data size.

## Build stages

Each stage ends with something usable.

1. **First sky:** Hipparcos stars, horizon, look around, search, change star.
2. **Full Milky Way neighbourhood:** Gaia data, block loading, dust, the edge.
3. **Soft light and Places:** Milky Way glow, nebulae, nearby galaxies as objects, and the star map. See [stage 3 design](2026-12-30-stage-3-soft-light-design.md).
4. **Other galaxies:** nearby galaxies only, with labels and at most 50% simulated stars. See [stage 4 design](2026-12-31-stage-4-other-galaxies-design.md), which replaces the notes on other galaxies and the galactic centre here once approved.

## Ideas for later stages

Wanted by Elaine, 2026-12-29. Details still to be designed and approved.

- **Places menu:** a menu of areas of the galaxy to explore, including the galactic centre. **[Elaine]** Each area puts you on a real star there, as everywhere else. Opened with a visible "Places" button or the M key, not Tab, which keyboard users need for moving between buttons. **[Elaine]** Suggested for stage 3, starting with places inside the map: Hyades, Pleiades, Taurus dark clouds, Orion Nebula, edge of the map. **[call]**
- **Places menu design:** the **Star map**: our part of the Galaxy seen from above, with a list beside it, chosen from three mock-ups on 2026-12-30. It should also mark famous or important landmarks. **[Elaine]**
- **Landmarks, approved 2026-12-30:** in four groups. **[Elaine]**
  - Clusters: Hyades, Scorpius–Centaurus, Pleiades, Beehive.
  - Nebulae: Taurus dark clouds, Helix, Dumbbell, Orion, Veil, Ring, North America.
  - Stars: Alpha Centauri, Sirius, Polaris, Betelgeuse, Antares, Deneb.
  - Wonders: TRAPPIST-1, 51 Pegasi, Vela Pulsar, Gaia BH1, edge of the map, galactic centre (stage 4).
- **Landmark marker:** on arrival, a marker shows where the landmark is in the sky, and says so when it cannot be seen. **[Elaine, for the black hole]** The same for every landmark. **[call]**
- **Where to stand:** the nearest visitable star, named or not. A first check found one within about 12 light-years of each landmark that is not itself a star. For Gaia BH1, a star about 10 light-years away, from which the black hole's companion star (Gaia DR4 4373465352415301632) is visible to the eye. **[call]**
- **Galactic centre:** a special destination in stage 4, by one of the stars whose orbits around the black hole Sagittarius A* have been measured. **[Elaine]** Most of the sky there would be simulated, because dust hides the core from Gaia. It would be the one exception to "real data only in the Milky Way", labelled like the other galaxies, with the simulated percentage always shown.

## How we know it is right

- From Earth, the brightest stars match published positions, magnitudes and constellations.
- From Alpha Centauri, the Sun appears in Cassiopeia at about magnitude 0.5.
- The Sun drops out of sight at about 70 light-years when there is no dust.
- Star counts from Earth to magnitude 6.5 are close to the accepted figure of about 9,000 over the whole sky.
- Every simulated object is labelled as such, and none appears in a Milky Way sky.

## To confirm during the build

- Download size and reuse terms for the dust map. If unsuitable, choose another published 3D map.
- Gaia archive limits per query; the download is split into pieces to suit.
- Required credits for each dataset, shown on an About page.
- Real star count and file size after the full download. If too large, tighten the magnitude 7 limit first.
