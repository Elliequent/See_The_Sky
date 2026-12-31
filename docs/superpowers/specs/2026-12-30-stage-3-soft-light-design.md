# Stage 3: soft light and Places

Status: approved by Elaine 2026-12-30

Part of [See the Sky: design](2026-12-28-see-the-sky-design.md). **[Elaine]** = decided by Elaine. **[call]** = proposed by Claude, open to correction.

## Intent

Make the sky something you say "ooh" at, and make the best places in it easy to find. The app stays a fun tool, not a simulation. The general rule: **turn up what is real, never add what isn't.** **[Elaine]**

Two mock-ups show the look: [soft light](https://claude.ai/artifact/MfZJdsjsTmAvcXyZNYucK8) and [star map](https://claude.ai/artifact/B6d4T8Jk26VukJ5LM5W46f). Both links are private to Elaine.

## What you will see

### Milky Way glow

- Every sky has the glow, worked out for the star you are standing by. It is drawn at 1.5 times the measured light, in the stars' own colours turned up. It was 3 times until 2026-12-31, when it outshone the nebulae; faint nebulae stay at 3. **[Elaine]**
- There is no brightness slider in the app. **[call]**
- On arrival the stars appear first. The glow fades in when it is ready, a few seconds later on Elaine's PC. **[call]**
- The status line reads "Measured sky, with its glow and colours turned up."

### Nebulae and galaxies

- About 50 nebulae, plus Andromeda, Triangulum and both Magellanic Clouds, as soft coloured patches. They have no invented swirls or filaments. **[call]**
- Position, size, distance and brightness come from published sources. Brightness and colour are then turned up, as for the glow. Glowing gas is pink; dust lit by stars is blue; small round nebulae such as the Ring are blue-green. **[call]**
- Nebulae grow as you get closer, and one you stand inside surrounds you. Dust dims them like stars.
- Dark clouds, such as Taurus, are not drawn as objects. They show as gaps, because the dust map already dims what lies behind them.
- Clicking a patch opens the same details panel as a star: name, what it is, distance from here and from Earth, and source. There is no "Go to this star" button on it. **[call]**

### Places

- A **Places** button in the dock, or the **M** key, opens the star map. M or Esc closes it. M does nothing while you are typing in the search box. **[Elaine: button and M]**
- The map shows our part of the Galaxy from above, with the edge of the map drawn and your current star marked. Beside it is a list in four groups: Clusters, Nebulae, Stars, Wonders. **[Elaine]**
- The list has the 22 approved landmarks that can be visited in this stage, and says which star you will stand by and how far it is from the landmark.
- The galactic centre is listed as "Coming later" and cannot be chosen until stage 4. **[call]**
- On a phone, the list sits under the map, and labels must not overlap.

### Arriving at a landmark

- You face the landmark, and a ring and short note mark it. **[Elaine, for the black hole]** If it is below the horizon, the horizon is rotated first. **[call]**
- The note says so when the landmark cannot be seen. For Gaia BH1: "This star circles a black hole. You can't see the hole itself, because it gives off no light."
- If you stand on the landmark itself, such as Sirius, there is nothing to mark, because your own star is never shown. The note says what is special about this sky instead. The view faces home, towards the Sun. **[call]**
- The note goes away when you close it or travel on. **[call]**

## Not included

- Other galaxies as destinations, and the galactic centre (stage 4)
- Invented detail in nebulae, photographs of nebulae, twinkling, shooting stars
- Hosting

**It has failed if** the glow hides the stars, if a colour or shape has no real source behind it, or if a place in the menu leads to a sky with nothing to notice.

## Approaches

| Glow | Trade-off | Outcome |
|---|---|---|
| Add up all 22.6 million stars in the browser | Exact, but a 410 MB download | Rejected |
| Prepare a finished glow picture per place | Quick, but works only for the landmarks | Rejected: you can visit any star |
| **Add stars up into boxes beforehand; the browser adds up the boxes** | Slightly less exact | **Picked [call]**, after a trial |

**The trial.** Boxes 50 parsecs wide (100 beyond 1,250 parsecs) hold the light of the stars in about 1 MB. Bright and named stars are always loaded, so they are added one by one. Skies from the Sun, near Gaia BH1 and beside the Orion Nebula each took under 4 seconds, even with other work running. Compared with adding up every star, total light was within 2%. In the brighter parts of the sky the typical difference was 3 to 5%, and 14% or less for nine-tenths of it.

The look of nebulae (soft patches) and the Places menu (star map) were chosen from mock-ups.

## How it works

- **Data preparation** gains two outputs: a box file, and a small file of nebulae, galaxies and landmarks. Landmarks name their star by catalogue number, so a rebuilt map cannot point them at the wrong star.
- **Glow calculation** is a pure function: boxes, dust, bright stars and viewpoint in; an all-sky colour picture out. It runs in the background so the page stays responsive. Stars drawn individually are taken out of their boxes, so no light counts twice. Leaving before it finishes cancels it.
- **Drawing** adds one layer behind the stars for the glow and patches. Light fades near the horizon.
- **Places** is its own interface file, not added to `main.ts`, which is already the largest.
- If the glow or nebula file fails to load, the stars still work, and the status line says what is missing.
- Extra download to open the app: 2 MB at most, excluding the small pictures in the Places list, which load when it opens.
- The About page describes the glow, nebulae and colours, and credits each new source.

## How we know it is right

- The box method matches the star-by-star sum within the limits above, at the three trial places.
- From Earth, the band runs through the right constellations, and the Great Rift and Coalsack are dark.
- From Earth, each nebula and galaxy is at its published position and size.
- The Magellanic Clouds and Andromeda barely move between places in the Milky Way; nearby nebulae do.
- Every landmark opens a loaded sky, with its marker on screen, on both a computer and a phone.
- No star, nebula or glow is simulated: the corner still reads 0%.

## To confirm during the build

- Published size, distance and brightness for each nebula and landmark, and the reuse terms of each source. The mock-ups used estimates. An object without a sound source is left out, unless it is a landmark; then Elaine decides.
- Glow time on a phone or slower computer. If it is far slower, use fewer, larger boxes there.
