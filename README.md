# See the Sky

Sit under the night sky of a planet around another star. Every star you see is a real, catalogued one.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer.

```
npm install
npm run data
npm run dev
```

`npm run data` downloads the star catalogues (about 40 MB) and prepares them. You only need it once. Then open the address that `npm run dev` prints.

Drag or use the arrow keys to look around. Scroll, pinch, or press + and - to zoom. Click a star to see what it is, or to go there.

## What is real

- Star positions, brightness and colour come from measurements. Nothing is simulated.
- The planet and its tilt are imagined, so the horizon is arbitrary. "Rotate horizon" shows the other half of the sky.
- You can visit stars up to 1,000 parsecs (about 3,260 light-years) from the Sun whose distance is known to within 20%.

## Known limits of this version

- Beyond about 30 light-years from the Sun, dim stars near your chosen star are missing. The app says so.
- Dust, the Milky Way's glow, nebulae and other galaxies are not shown yet.
- 206 stars visible from Earth have no usable distance, so they appear only in Earth's sky.

## Develop

```
npm test         # calculations, including checks against the real catalogue
npm run check    # drives the real app in Microsoft Edge, saves pictures to test-output/
npm run build    # writes a static site to dist/
```

The design and plans are in `docs/superpowers/`.

## Data credits

- **HYG star database v4.1** by David Nash (astronexus), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). <https://github.com/astronexus/HYG-Database>. The files in `public/data/` are a filtered adaptation of it, so they carry the same licence.
- **Hipparcos, the New Reduction** (F. van Leeuwen, 2007), catalogue I/311, from the VizieR service, CDS, Strasbourg. The original observations are from ESA's Hipparcos mission.
