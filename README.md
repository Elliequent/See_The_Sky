# See the Sky

Sit under the night sky of a planet around another star. Every star you see is a real, catalogued one.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer.

```
npm install
npm run data
npm run dev
```

`npm run data` downloads the star catalogues and dust map (about 3 GB) and prepares them. The prepared files take another 410 MB. You only need it once. Allow most of a day: the archives are shared, so it asks for a little at a time. If it stops, run it again and it carries on where it left off. Then open the address that `npm run dev` prints.

If Zenodo refuses the dust map ("unusual traffic"), open the address the script prints in a browser and save the 3.3 GB file as `data/raw/mean_and_std_healpix.fits`. Then run `npm run data` again.

Drag or use the arrow keys to look around. Scroll, pinch, or press + and - to zoom. Press M or **Places** for a map of star clusters, nebulae and other landmarks to visit. Click a star to see what it is, or to go there. Click a nebula or galaxy to see what it is. Search covers stars with names or designations; millions more have only a Gaia number, and you reach those by clicking them.

## What is real

The rule for the whole app: turn up what is real, never add what isn't.

- Star positions, brightness and colour come from measurements. Nothing is simulated.
- The Milky Way's glow is the added-up light of 22 million measured stars, worked out for where you stand. It is drawn at 1.5 times its measured brightness, with its colours turned up.
- 37 nebulae and 4 galaxies are at their measured places, sizes and distances. They are drawn as soft shapes, without fine detail, and very small ones look a little larger. Faint ones are turned up too, but bright ones are held back so the stars still show. Their colours show what kind of thing they are.
- Dust between the stars dims and reddens them, using a measured 3D map.
- The planet and its tilt are imagined, so the horizon is arbitrary. "Rotate horizon" shows the other half of the sky.
- You can visit stars up to 1,000 parsecs (about 3,260 light-years) from the Sun whose distance is known to within 20%.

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

To rebuild one part of the data from files you already have: `npm run data:glow` for the Milky Way's glow, `npm run data:objects` for nebulae, galaxies and places.

The design and plans are in `docs/superpowers/`.

## Data credits

- **Gaia Data Release 4.** This work has made use of data from the European Space Agency (ESA) mission [Gaia](https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium ([DPAC](https://www.cosmos.esa.int/web/gaia/dpac/consortium)). Funding for the DPAC has been provided by national institutions, in particular the institutions participating in the Gaia Multilateral Agreement.
- **Dust map** by G. Edenhofer and others (2024), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), reduced to a coarse grid. <https://doi.org/10.5281/zenodo.10658339>
- **HYG star database v4.1** by David Nash (astronexus), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). <https://github.com/astronexus/HYG-Database>. The files in `public/data/` are a filtered adaptation of it, so they carry the same licence.
- **Hipparcos, the New Reduction** (F. van Leeuwen, 2007), catalogue I/311, from the VizieR service, CDS, Strasbourg. The original observations are from ESA's Hipparcos mission.
- **OpenNGC** by Mattia Verga, licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). <https://github.com/mattiaverga/OpenNGC>. `public/data/objects.json` is a filtered adaptation of it, so it carries the same licence. OpenNGC draws on the NASA/IPAC Extragalactic Database (NED), HyperLeda, the SIMBAD database at CDS, Strasbourg, and NASA's HEASARC.
- **Distances of nebulae, galaxies and places**: Gaia Data Release 4; parallaxes in SIMBAD; Breuval and others (2023), Damiani and others (2019), Dodson and others (2003), Fesen and others (2021), Galli and others (2018), Gillon (2024), Graczyk and others (2020), Kounkel and others (2017), Kuhn and others (2020), Li and others (2021), Lin and others (2023), Pietrzyński and others (2019), Shull and others (2021), Zhao and others (2020). The app names the source for each one.
