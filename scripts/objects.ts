import type { Group, Kind } from '../src/objects.ts';

/**
 * Nebulae, galaxies and landmarks, chosen by hand. Positions, sizes and brightness come from OpenNGC.
 * Left out: anything whose listed brightness is really that of a star or cluster, or whose distance has no good source.
 */
export interface ObjectEntry {
  /** Name in OpenNGC. */
  id: string;
  name: string;
  kind: Kind;
  what: string;
  /** Parsecs, or the star that lights it, whose distance is in our own catalogue. */
  distance: number | { star: string };
  from: string;
  /** Right ascension and declination in degrees, where OpenNGC marks one part of something larger. */
  centre?: [number, number];
}

const KOUNKEL = 'Kounkel and others (2017)';
const KUHN = 'Kuhn and others (2020)';
const NURSERY = 'A cloud of glowing gas where stars are forming';
const STARLIT = 'Dust shining with the light of nearby stars';
const LEFTOVER = 'Gas thrown off by a dying star';
const WRECK = 'The wreck of an exploded star';

/** Round nebulae: distance from the parallax of the central star. */
const shell = (id: string, name: string, parallax: number, number: string): ObjectEntry => ({
  id, name, kind: 'shell', what: LEFTOVER, distance: 1000 / parallax, from: `Gaia DR4, star ${number}`,
});

export const OBJECTS: ObjectEntry[] = [
  { id: 'NGC1976', name: 'Orion Nebula', kind: 'gas', what: NURSERY, distance: { star: 'Theta-2 Orionis' }, from: 'its star Theta-2 Orionis' },
  { id: 'NGC1982', name: 'De Mairan’s Nebula', kind: 'gas', what: NURSERY, distance: { star: 'Theta-2 Orionis' }, from: 'its neighbour Theta-2 Orionis' },
  { id: 'NGC1973', name: 'NGC 1973', kind: 'dust', what: STARLIT, distance: 388, from: KOUNKEL },
  { id: 'NGC1975', name: 'NGC 1975', kind: 'dust', what: STARLIT, distance: 388, from: KOUNKEL },
  { id: 'NGC2068', name: 'Messier 78', kind: 'dust', what: STARLIT, distance: 388, from: KOUNKEL },
  { id: 'NGC2071', name: 'NGC 2071', kind: 'dust', what: STARLIT, distance: 388, from: KOUNKEL },
  { id: 'IC0434', name: 'IC 434', kind: 'gas', what: 'Glowing gas behind the Horsehead', distance: 420, from: KOUNKEL },
  { id: 'NGC1499', name: 'California Nebula', kind: 'gas', what: 'Gas made to glow by the hot star Menkib', distance: { star: 'Menkib' }, from: 'its star Menkib' },
  { id: 'IC0405', name: 'Flaming Star Nebula', kind: 'gas', what: 'Gas lit by a runaway star, AE Aurigae', distance: { star: 'HIP 24575' }, from: 'its star AE Aurigae' },
  { id: 'NGC2238', name: 'Rosette Nebula', kind: 'gas', what: NURSERY, distance: 1000 / 0.64, from: 'parallax in SIMBAD' },
  { id: 'NGC3372', name: 'Carina Nebula', kind: 'gas', what: NURSERY, distance: 2350, from: 'Shull and others (2021)' },
  { id: 'NGC6523', name: 'Lagoon Nebula', kind: 'gas', what: NURSERY, distance: 1325, from: 'Damiani and others (2019)' },
  { id: 'NGC6514', name: 'Trifid Nebula', kind: 'gas', what: NURSERY, distance: 1000 / 0.79, from: 'parallax in SIMBAD' },
  { id: 'NGC6618', name: 'Omega Nebula', kind: 'gas', what: NURSERY, distance: 1000 / 0.6, from: 'parallax in SIMBAD' },
  { id: 'NGC7000', name: 'North America Nebula', kind: 'gas', what: NURSERY, distance: 795, from: KUHN },
  { id: 'IC5070', name: 'Pelican Nebula', kind: 'gas', what: NURSERY, distance: 795, from: KUHN },
  { id: 'NGC6960', name: 'Veil Nebula', kind: 'gas', what: WRECK, distance: 725, from: 'Fesen and others (2021)', centre: [312.75, 30.67] },
  { id: 'NGC6992', name: 'Eastern Veil', kind: 'gas', what: WRECK, distance: 725, from: 'Fesen and others (2021)' },
  { id: 'NGC1952', name: 'Crab Nebula', kind: 'gas', what: WRECK, distance: 1900, from: 'Lin and others (2023)' },
  { id: 'IC0443', name: 'Jellyfish Nebula', kind: 'gas', what: WRECK, distance: 1800, from: 'Zhao and others (2020)' },

  shell('NGC7293', 'Helix Nebula', 4.937, '6628874205642084224'),
  shell('NGC6853', 'Dumbbell Nebula', 2.564, '1827256624493300096'),
  shell('NGC6720', 'Ring Nebula', 1.213, '2090486618786534784'),
  shell('NGC1360', 'NGC 1360', 2.375, '5084896688945791232'),
  shell('NGC1514', 'Crystal Ball Nebula', 2.208, '168937010969340160'),
  shell('NGC3587', 'Owl Nebula', 1.25, '843950873117830528'),
  shell('NGC3132', 'Southern Ring Nebula', 1.177, '5420219732228461184'),
  shell('NGC3242', 'Ghost of Jupiter', 0.792, '5668874905325843456'),
  shell('NGC7009', 'Saturn Nebula', 0.694, '6889338034837425920'),
  shell('NGC6543', 'Cat’s Eye Nebula', 0.689, '1633325248917020928'),
  shell('IC0418', 'IC 418', 0.678, '2985789113026163584'),
  shell('NGC6826', 'Blinking Planetary', 0.665, '2135352396915239808'),
  shell('NGC1535', 'NGC 1535', 0.615, '3189152962633165056'),
  shell('NGC7662', 'Blue Snowball', 0.543, '1924818288379268736'),
  shell('NGC6210', 'NGC 6210', 0.535, '1299564195037054592'),
  shell('NGC5882', 'NGC 5882', 0.457, '6000019147299399936'),
  shell('NGC2392', 'NGC 2392', 0.45, '865037169677723904'),

  { id: 'NGC0224', name: 'Andromeda Galaxy', kind: 'galaxy', what: 'The nearest big galaxy to ours', distance: 761_000, from: 'Li and others (2021)' },
  { id: 'NGC0598', name: 'Triangulum Galaxy', kind: 'galaxy', what: 'A smaller spiral galaxy near Andromeda', distance: 840_000, from: 'Breuval and others (2023)' },
  { id: 'ESO056-115', name: 'Large Magellanic Cloud', kind: 'galaxy', what: 'A small galaxy beside ours', distance: 49_590, from: 'Pietrzyński and others (2019)' },
  { id: 'NGC0292', name: 'Small Magellanic Cloud', kind: 'galaxy', what: 'A small galaxy beside ours', distance: 62_440, from: 'Graczyk and others (2020)' },
];

export interface LandmarkEntry {
  id: string;
  group: Group;
  name: string;
  /** In the list of places. */
  text: string;
  /** On arrival. */
  note: string;
  /** A name, or a Gaia DR4 number, or null to look from wherever you are. */
  star: string | null;
  /**
   * What to look at. An object from the list above, a place (right ascension, declination, parsecs), a Gaia star,
   * the way the map runs out, or nothing if you are standing on it or in the middle of it.
   */
  at: { object: string } | { place: [number, number, number]; from: string } | { star: string } | 'edge' | null;
}

export const LANDMARKS: LandmarkEntry[] = [
  { id: 'hyades', group: 'clusters', name: 'Hyades', star: 'Chamukuy', at: null,
    text: 'The nearest star cluster. 61 brilliant stars, where Earth has 16.',
    note: 'You are among the nearest star cluster to the Sun. 61 brilliant stars shine here, where Earth has 16.' },
  { id: 'scorpius', group: 'clusters', name: 'Scorpius–Centaurus', star: 'Acrab', at: null,
    text: 'Among hot young stars. 29 brilliant ones, where Earth has 16.',
    note: 'You are among a huge, loose family of hot young stars. Look for blue-white ones.' },
  { id: 'pleiades', group: 'clusters', name: 'Pleiades', star: 'Maia', at: null,
    text: 'Inside the Seven Sisters, with 71 brilliant stars around you.',
    note: 'You are inside the Seven Sisters, with 71 brilliant stars around you. Earth has 16.' },
  { id: 'beehive', group: 'clusters', name: 'Beehive', star: '38 Cancri', at: null,
    text: '85 brilliant stars, where Earth has 16.',
    note: 'You are inside a swarm of stars: 85 brilliant ones, where Earth has 16.' },

  { id: 'taurus', group: 'nebulae', name: 'Taurus dark clouds', star: 'Gaia DR4 164518589131083136', at: { place: [64.6, 28.3, 129.5], from: 'Galli and others (2018)' },
    text: 'Among thick dust that hides much of the sky.',
    note: 'Thick dust lies here. It gives off no light, but it hides the stars behind it.' },
  { id: 'helix', group: 'nebulae', name: 'Helix Nebula', star: 'Gaia DR4 6629285358566172288', at: { object: 'NGC7293' },
    text: 'Gas thrown off by a dying star much like our Sun.',
    note: 'Gas thrown off by a dying star much like our Sun.' },
  { id: 'dumbbell', group: 'nebulae', name: 'Dumbbell Nebula', star: 'Gaia DR4 1827264492870199680', at: { object: 'NGC6853' },
    text: 'The first nebula of its kind ever found, in 1764.',
    note: 'The first nebula of its kind ever found, in 1764. A dying star threw off this gas.' },
  { id: 'orion', group: 'nebulae', name: 'Orion Nebula', star: 'Theta-2 Orionis', at: { object: 'NGC1976' },
    text: 'The nearest place where giant stars are forming.',
    note: 'You are inside the nebula, so its pink glow is all around you. Giant stars are forming here.' },
  { id: 'veil', group: 'nebulae', name: 'Veil Nebula', star: 'Gaia DR4 1864873017525284864', at: { object: 'NGC6992' },
    text: 'The wreck of a star that exploded thousands of years ago.',
    note: 'The wreck of a star that exploded thousands of years ago. This is its brightest part.' },
  { id: 'ring', group: 'nebulae', name: 'Ring Nebula', star: 'Gaia DR4 2090499778566321792', at: { object: 'NGC6720' },
    text: 'A glowing shell around a star that has burned out.',
    note: 'A glowing shell of gas around a star that has burned out.' },
  { id: 'namerica', group: 'nebulae', name: 'North America Nebula', star: 'Gaia DR4 2162237552168658688', at: { object: 'NGC7000' },
    text: 'A huge cloud of glowing gas in Cygnus.',
    note: 'You are inside a huge cloud of glowing gas. From Earth, its shape looks like North America.' },

  { id: 'alphacen', group: 'stars', name: 'Alpha Centauri', star: 'Rigil Kentaurus', at: null,
    text: 'The closest stars to home. Our Sun joins Cassiopeia.',
    note: 'The closest stars to home. Almost every constellation looks the same, but the Sun has joined Cassiopeia.' },
  { id: 'sirius', group: 'stars', name: 'Sirius', star: 'Sirius', at: null,
    text: 'The brightest star in Earth’s night sky.',
    note: 'The brightest star in Earth’s night sky. From here, it is the Sun that is just a point of light.' },
  { id: 'polaris', group: 'stars', name: 'Polaris', star: 'Polaris', at: null,
    text: 'The North Star. From here, north is somewhere else.',
    note: 'Earth’s North Star. The constellations you know are gone, and the Sun is too faint to see.' },
  { id: 'betelgeuse', group: 'stars', name: 'Betelgeuse', star: 'Betelgeuse', at: null,
    text: 'A red giant that will one day explode.',
    note: 'A red giant that will one day explode. The Sun is too faint to see from here.' },
  { id: 'antares', group: 'stars', name: 'Antares', star: 'Antares', at: null,
    text: 'The red heart of Scorpius.',
    note: 'The red heart of Scorpius. Many of the bright stars around you were born in the same family.' },
  { id: 'deneb', group: 'stars', name: 'Deneb', star: 'Deneb', at: null,
    text: 'One of the most powerful stars you can see from Earth.',
    note: 'One of the most powerful stars you can see from Earth. Few of the stars in Earth’s sky reach this far.' },

  { id: 'trappist', group: 'wonders', name: 'TRAPPIST-1', star: 'HIP 112774', at: { place: [346.6264, -5.0434, 12.467], from: 'Gaia, in Gillon (2024)' },
    text: 'A dim red star with seven rocky planets.',
    note: 'A dim red star with seven rocky planets. It is too faint to see, even from here.' },
  { id: 'peg51', group: 'wonders', name: '51 Pegasi', star: 'Helvetios', at: null,
    text: 'The first Sun-like star found to have a planet, in 1995.',
    note: 'The first Sun-like star found to have a planet, in 1995.' },
  { id: 'vela', group: 'wonders', name: 'Vela Pulsar', star: 'Gaia DR4 5522744896563906048', at: { place: [128.8361, -45.1764, 287], from: 'Dodson and others (2003)' },
    text: 'A dead star spinning 11 times a second.',
    note: 'A dead star, spinning 11 times a second. It is too faint to see.' },
  { id: 'bh1', group: 'wonders', name: 'Gaia BH1', star: 'Gaia DR4 4373653746860657152', at: { star: 'Gaia DR4 4373465352415301632' },
    text: 'The nearest known black hole. It gives off no light, so you won’t see it.',
    note: "This star circles a black hole. You can't see the hole itself, because it gives off no light." },
  { id: 'sgra', group: 'wonders', name: "Our galaxy's black hole", star: null, at: { place: [266.41684, -29.00781, 8277], from: 'GRAVITY Collaboration (2022)' },
    text: 'Four million times as heavy as the Sun. Look towards it from wherever you are.',
    note: 'The giant black hole at the centre of our galaxy is this way, about 27,000 light-years from Earth. It is too far away to see, and gives off no light.' },
  { id: 'core', group: 'wonders', name: 'Beside the black hole', star: 'S301', at: { place: [266.41684, -29.00781, 8277], from: 'GRAVITY Collaboration (2022)' },
    text: 'The most crowded sky there is. Over 99% of its stars are simulated.',
    note: 'You are at the centre of our galaxy. The dark disc is a black hole four million times as heavy as the Sun, in a ring of hot gas.' },
  { id: 'edge', group: 'wonders', name: 'Edge of the map', star: '26 Cephei', at: 'edge',
    text: 'As far as our measurements reach. Beyond here we don’t guess.',
    note: 'The map runs out this way. Darkness here may be missing data, not empty space.' },
];
