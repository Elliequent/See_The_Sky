/** The galaxies you can visit, their published shapes, and the places to stand in them. */
export interface GalaxyShape {
  id: 'lmc' | 'smc' | 'm33' | 'm31';
  name: string;
  /** Its middle, in degrees. */
  ra: number;
  dec: number;
  /** Parsecs. */
  distance: number;
  /** Degrees from face-on. */
  tilt: number;
  /** Position angle (degrees, north through east) of the line where the disc crosses the plane of the sky. */
  lineOfNodes: number;
  /** Position angle of the edge nearest to us. */
  nearSide: number;
  /** Parsecs: how quickly stars thin out above and below the disc (exponential scale height). */
  thickness: number;
  /** Magnitudes in V lost to dust on the way here, on average. */
  dimming: number;
  /** The brightness (V) and colour (B-V) of the whole galaxy, as seen from Earth. */
  seen: { v: number; bv: number };
  /** For a galaxy whose light is drawn from its published profile: parsecs over which the disc fades, and its bulge. */
  profile?: { length: number; bulge?: { share: number; radius: number; index: number } };
  /** Its own motion across the sky, in thousandths of an arcsecond a year. */
  motion: [east: number, north: number];
  sources: string[];
}

/** Brightness and colour of each: OpenNGC. */
export const GALAXIES: GalaxyShape[] = [
  {
    id: 'lmc', name: 'Large Magellanic Cloud', ra: 80.6, dec: -69.8, distance: 49_590,
    tilt: 25.32, lineOfNodes: 142.34, nearSide: 52.34, thickness: 270, dimming: 0.25, seen: { v: 0.29, bv: 0.51 }, motion: [1.871, 0.391],
    sources: [
      'Distance: Pietrzyński and others (2019)', 'Middle, tilt and near side: Oden and others (2025)',
      'Thickness: van der Marel (2004), for its inner part. It is thicker further out',
      'Dimming: Skowron and others (2021)', 'Motion: Gaia Collaboration, Luri and others (2021)',
    ],
  },
  {
    // Not a disc: a cloud stretched out along our line of sight. The thickness gives the published spread of 4,300 parsecs.
    id: 'smc', name: 'Small Magellanic Cloud', ra: 12.8, dec: -73.15, distance: 62_440,
    tilt: 0, lineOfNodes: 0, nearSide: 0, thickness: 4300 / Math.SQRT2, dimming: 0.12, seen: { v: 2.3, bv: 0.45 }, motion: [0.686, -1.237],
    sources: [
      'Distance: Graczyk and others (2020)', 'Middle: Cioni and others (2000)', 'Depth: Muraveva and others (2018)',
      'Dimming: Skowron and others (2021)', 'Motion: Gaia Collaboration, Luri and others (2021)',
    ],
  },
  {
    id: 'm33', name: 'Triangulum Galaxy', ra: 23.4621, dec: 30.6599, distance: 840_000,
    tilt: 55, lineOfNodes: 201.1, nearSide: 291.1, thickness: 200, dimming: 0.11, seen: { v: 5.79, bv: 0.56 }, profile: { length: 2250 }, motion: [0, 0],
    sources: [
      'Distance: Breuval and others (2023)', 'Tilt: Koch and others (2018)',
      'Near side: worked out from its trailing arms and its half that is moving away',
      'Thickness: Williams and others (2019)', 'Dimming: Schlafly and Finkbeiner (2011)',
    ],
  },
  {
    id: 'm31', name: 'Andromeda Galaxy', ra: 10.6847, dec: 41.2687, distance: 761_000,
    tilt: 77, lineOfNodes: 38, nearSide: 308, thickness: 770, dimming: 0.17, seen: { v: 3.44, bv: 0.85 },
    profile: { length: 5300, bulge: { share: 0.28, radius: 1000, index: 2.2 } }, motion: [0, 0],
    sources: [
      'Distance: Li and others (2021)', 'Tilt: Walterbos and Kennicutt (1987, 1988)',
      'Thickness and near side: Dalcanton and others (2023)', 'Dimming: Schlafly and Finkbeiner (2011)',
    ],
  },
];

export interface AwayPlace {
  id: string;
  galaxy: GalaxyShape['id'];
  name: string;
  /** In the list of places. */
  text: string;
  /** On arrival. */
  note: string;
  /** Where to look for a star to stand by, in degrees. */
  ra: number;
  dec: number;
}

export const PLACES: AwayPlace[] = [
  {
    id: 'lmc-tarantula', galaxy: 'lmc', name: 'Beside the Tarantula', ra: 84.6767, dec: -69.1009,
    text: 'Among the most brilliant young stars we know of.',
    note: 'You are near the Tarantula, where some of the heaviest stars known were born.',
  },
  {
    id: 'lmc-bar', galaxy: 'lmc', name: 'In the crowded bar', ra: 80.6, dec: -69.8,
    text: 'The bright, packed middle of the Large Magellanic Cloud.',
    note: 'You are in the bar of stars that runs across the middle of this galaxy.',
  },
  {
    id: 'lmc-disc', galaxy: 'lmc', name: 'Out in the quiet disc', ra: 84.5, dec: -71.5,
    text: 'A calmer sky, with our own galaxy hanging in it.',
    note: 'You are away from the bright middle of this galaxy.',
  },
  {
    id: 'smc-heart', galaxy: 'smc', name: 'In its heart', ra: 12.8, dec: -73.15,
    text: 'The middle of a small galaxy, stretched out by its neighbour.',
    note: 'You are in the middle of the Small Magellanic Cloud.',
  },
  {
    id: 'smc-nursery', galaxy: 'smc', name: 'Beside its star nursery', ra: 14.771, dec: -72.176,
    text: 'Near NGC 346, where this galaxy is busiest making stars.',
    note: 'You are near NGC 346, the busiest star nursery in this galaxy.',
  },
];
