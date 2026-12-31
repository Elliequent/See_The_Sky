# See the Sky

**Open it: <https://elliequent.github.io/See_The_Sky/>**

Sit under the night sky of a planet around another star. In our own galaxy, every star you see is a real, catalogued one, except beside the black hole at its centre. You can also stand in four other galaxies. Where any of the sky is simulated, the app says how much.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer.

```
npm install
npm run data
npm run dev
```

That builds everything from the original archives. To skip it, download `see-the-sky-data.tar.gz` from the [data-1 release](https://github.com/Elliequent/See_The_Sky/releases/tag/data-1) and unpack it into `public/` with `tar -xzf see-the-sky-data.tar.gz -C public`.

`npm run data` downloads the star catalogues, dust map and Hubble star lists (about 7 GB) and prepares them. The prepared files take another 450 MB. You only need it once. Allow most of a day: the archives are shared, so it asks for a little at a time. If it stops, run it again and it carries on where it left off. Then open the address that `npm run dev` prints.

If Zenodo refuses the dust map ("unusual traffic"), open the address the script prints in a browser and save the 3.3 GB file as `data/raw/mean_and_std_healpix.fits`. Then run `npm run data` again.

Drag or use the arrow keys to look around. Scroll, pinch, or press + and - to zoom. Press M or **Places** for a map of star clusters, nebulae and other landmarks to visit. Click a star to see what it is, or to go there. Click a nebula or galaxy to see what it is. Search covers stars with names or designations; millions more have only a Gaia number, and you reach those by clicking them.

## What is real

The rule for the whole app: turn up what is real, never add what isn't. The galactic core is the one exception in our own galaxy.

- Star positions, brightness and colour come from measurements. In the Milky Way, no star is simulated except at the core.
- The Milky Way's glow is the added-up light of 22 million measured stars, worked out for where you stand. It is drawn at 1.5 times its measured brightness, with its colours turned up.
- 37 nebulae and 4 galaxies are at their measured places, sizes and distances. They are drawn as soft shapes, without fine detail, and very small ones look a little larger. Faint ones are turned up too, but bright ones are held back so the stars still show. Their colours show what kind of thing they are.
- Dust between the stars dims and reddens them, using a measured 3D map.
- The planet and its tilt are imagined, so the horizon is arbitrary. "Rotate horizon" shows the other half of the sky.
- The ground is imagined. It is made in the browser from the star's own number, so each star has its own and it is the same every time. It is lit by the sky as drawn.
- You can visit stars up to 1,000 parsecs (about 3,260 light-years) from the Sun whose distance is known to within 20%.

### At the galactic core

**Places**, then **Wonders**, then **Beside the black hole** takes you to the star S301, about 12 times the Earth-Sun distance from the black hole at the centre of our galaxy.

- Over 99% of the stars are simulated, and the corner says so. This is the one exception to the 50% limit below.
- 40 stars, S301 among them, are real. They are placed from their published orbits, as they were in early 2023. S301's orbit has two mirror-image solutions that fit equally well, and the first is used.
- How crowded the simulated stars are, and how that falls away, is measured by infrared surveys. Beyond about 10 light-years from the hole, how fast it falls away is estimated. Their mixture is that of the stars near the Sun. Bright giants are left out close in, where surveys find few.
- Only about 200,000 of the brightest are drawn one by one. The glow stands for the rest, and its shape is drawn, not measured.
- The size of the black disc and the bending of light follow the textbook formulas, using the measured mass and distance.
- The ring of hot gas is real, but it shines mostly in radio waves. Eyes would not see it like this, and its look is drawn.

### In other galaxies

You can visit a few places in the Large and Small Magellanic Clouds, Triangulum and Andromeda, from **Places**, then **Galaxies**.

- You always stand by a real recorded star. The bright stars around you are real too: Gaia recorded them in the Magellanic Clouds, and Gaia and Hubble in Triangulum and Andromeda.
- How deep each star lies in its galaxy is estimated from the galaxy's published shape, so the patterns of stars are not the true ones.
- Stars too faint to have been recorded are simulated, following the mixture of stars near the Sun. The corner always gives the share, counted from the finished file. A place that would be more than 50% simulated is left out.
- Hubble's pictures of Triangulum end about 1,500 light-years to one side of each place there, so some fainter stars on that side are missing. The app says so.
- The glow of the Magellanic Clouds follows the starlight Gaia recorded. The glow of Triangulum and Andromeda is drawn from their published shape and brightness, without spiral arms.
- The Milky Way seen from outside is drawn from a published model. Its bright middle is held back so that its arms show, and how bright the arms are is a guess.
- Dust inside these galaxies is taken as one average value, and their nebulae are not shown.

## Known limits of this version

- Beyond about 2,450 light-years from the Sun you are near the edge of the map. The horizon marks which way the data runs out, and which dim stars are close by is only approximate. The app says so.
- Beyond about 330 light-years from the Sun, the dimmest red stars are left out, so a few very faint neighbours may be missing.
- Some close pairs of stars appear as one star with their combined light, as the old catalogues list them.
- About 1,300 bright entries in Gaia have no colour and often a badly wrong distance, so they are left out. Where Gaia and Hipparcos strongly disagree about a bright star, the app keeps a good Hipparcos distance.
- The dust map ends about 4,000 light-years from the Sun, and about 1,300 above and below the Milky Way's plane. No dust is assumed past that.
- The glow takes a few seconds to work out after you arrive, longer on a slow computer. The stars appear first.
- Only nebulae with a well-measured distance and brightness are included. Dark clouds show as gaps in the glow.
- A small number of stars visible from Earth have no usable distance, so they appear only in Earth's sky.

## Develop

```
npm test         # calculations, including checks against the real catalogue
npm run check    # drives the real app in Microsoft Edge, saves pictures to test-output/
npm run build    # writes a static site to dist/
npm run cards    # retakes the small pictures in the Places list, using Microsoft Edge
```

To rebuild one part of the data from files you already have: `npm run data:glow` for the Milky Way's glow, `npm run data:objects` for nebulae, galaxies and places, `npm run data:galaxies` for the skies of other galaxies.

The design and plans are in `docs/superpowers/`.

## Publish

Every push to `main` tests, builds and publishes the site to GitHub Pages (`.github/workflows/publish.yml`). The star data comes from a release. If you rebuild the data, run `npm run data:pack`, attach `release/see-the-sky-data.tar.gz` to a new release, change `data-1` in the workflow and in this file to its tag, and commit `data.sha256` with it.

## Licence

The code is under the [MIT licence](LICENSE). The star data is not: it keeps the licences listed below. The font and three.js licences are in [public/licences.txt](public/licences.txt).

## Data credits

- **Gaia Data Release 4.** This work has made use of data from the European Space Agency (ESA) mission [Gaia](https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium ([DPAC](https://www.cosmos.esa.int/web/gaia/dpac/consortium)). Funding for the DPAC has been provided by national institutions, in particular the institutions participating in the Gaia Multilateral Agreement.
- **Dust map** by G. Edenhofer and others (2024), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), reduced to a coarse grid. <https://doi.org/10.5281/zenodo.10658339>
- **HYG star database v4.1** by David Nash (astronexus), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). <https://github.com/astronexus/HYG-Database>. The files in `public/data/` are a filtered adaptation of it, so they carry the same licence.
- **Hipparcos, the New Reduction** (F. van Leeuwen, 2007), catalogue I/311, from the VizieR service, CDS, Strasbourg. The original observations are from ESA's Hipparcos mission.
- **PHATTER** (Panchromatic Hubble Andromeda Treasury: Triangulum Extended Region), B. Williams and others (2021), <https://doi.org/10.17909/t9-ksyp-na40>, and **PHAST** (Panchromatic Hubble Andromeda Southern Treasury), Z. Chen and others (2025), <https://doi.org/10.17909/aa43-mt38>. From the MAST archive, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), cut down and converted to standard colours (Sirianni and others, 2005).
- **Stars at the galactic core.** Orbits: S. Gillessen and others (2017), <https://arxiv.org/abs/1611.09144>; GRAVITY Collaboration (2022), <https://arxiv.org/abs/2112.07478>, also the black hole's mass and distance; K. Abd El Dayem and others (2026), <https://arxiv.org/abs/2607.12664>, for S301. Crowding: R. Schödel and others (2018), <https://arxiv.org/abs/1701.03817>. Missing giants: E. Gallego-Cano and others (2018), <https://arxiv.org/abs/1701.03816>. `public/core.json` lists the source of each orbit.
- **Shapes of other galaxies, and of our own from outside**: listed one by one in `scripts/galaxies.ts` and `scripts/galaxy-glow.ts`.
- **OpenNGC** by Mattia Verga, licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). <https://github.com/mattiaverga/OpenNGC>. `public/data/objects.json` is a filtered adaptation of it, so it carries the same licence. OpenNGC draws on the NASA/IPAC Extragalactic Database (NED), HyperLeda, the SIMBAD database at CDS, Strasbourg, and NASA's HEASARC.
- **Distances of nebulae, galaxies and places**: Gaia Data Release 4; parallaxes in SIMBAD; Breuval and others (2023), Damiani and others (2019), Dodson and others (2003), Fesen and others (2021), Galli and others (2018), Gillon (2024), Graczyk and others (2020), Kounkel and others (2017), Kuhn and others (2020), Li and others (2021), Lin and others (2023), Pietrzyński and others (2019), Shull and others (2021), Zhao and others (2020). The app names the source for each one.
