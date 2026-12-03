// config.js — the world of Emberline Grand Prix: tracks, cars and tuning.
// Every track is a closed loop of control points; the track builder smooths
// them into a drivable centreline. Cars differ in top speed, acceleration,
// grip and drift, so each one plays differently on each track.

export const WORLD = {
  laps: 3,
  racers: 6,
  roadHalfWidth: 46,
  offTrackGrip: 0.45,
  offTrackDrag: 0.55,
};

// A track is defined by control points in world units (y grows downwards).
// The shapes are original: a fast oval, a twisty ridge loop and a harbour
// circuit full of hairpins.
export const TRACKS = [
  {
    id: 'sunset-ridge',
    name: 'Sunset Ridge',
    tagline: 'Twisty ridge loop — brake early, carry speed through the sweepers',
    sky: ['#2b1a4d', '#7a2d5e', '#e2603f'],
    grassA: '#3d7a34',
    grassB: '#356e2d',
    road: '#3a3f4a',
    edge: '#e8e4d8',
    kerbA: '#d8443c',
    kerbB: '#f2ede0',
    points: [
      [400, 1150], [700, 900], [1050, 760], [1500, 700], [1950, 760],
      [2350, 900], [2650, 1150], [2750, 1500], [2500, 1800], [2050, 1900],
      [1700, 1750], [1350, 1850], [950, 1800], [600, 1600], [420, 1400],
    ],
  },
  {
    id: 'ember-oval',
    name: 'Ember Oval',
    tagline: 'Flat-out banking — slipstream, brake late, never lift',
    sky: ['#0f2a4d', '#1d5a8a', '#e08a3c'],
    grassA: '#4a7a2e',
    grassB: '#3f6d28',
    road: '#41454f',
    edge: '#e8e4d8',
    kerbA: '#f2b234',
    kerbB: '#22242a',
    points: [
      [500, 800], [1000, 620], [1900, 620], [2500, 800], [2700, 1250],
      [2500, 1700], [1900, 1880], [1000, 1880], [500, 1700], [300, 1250],
    ],
  },
  {
    id: 'harbour-hairpins',
    name: 'Harbour Hairpins',
    tagline: 'Dockside hairpins — late braking wins, one mistake costs a place',
    sky: ['#12263d', '#2d5a7a', '#d8a05a'],
    grassA: '#2e6a5e',
    grassB: '#285e53',
    road: '#3c4048',
    edge: '#e8e4d8',
    kerbA: '#d8443c',
    kerbB: '#f2ede0',
    points: [
      [420, 700], [900, 620], [1400, 660], [1850, 620], [2350, 700],
      [2600, 1050], [2300, 1300], [1900, 1150], [1750, 1500], [2100, 1750],
      [1600, 1900], [1100, 1750], [900, 1400], [500, 1300], [350, 1000],
    ],
  },
];

// Cars: silhouette, top speed (world units/s), accel, grip (lateral), drift.
export const CARS = [
  {
    id: 'comet',
    name: 'Comet S',
    desc: 'Balanced — quick everywhere',
    color: '#ff4d3d',
    dark: '#a8231a',
    topSpeed: 620,
    accel: 430,
    grip: 3.4,
    drift: 0.55,
    body: 'wedge',
  },
  {
    id: 'falcon',
    name: 'Falcon GT',
    desc: 'Fastest flat out, slides wide',
    color: '#2f7bff',
    dark: '#174a9e',
    topSpeed: 690,
    accel: 380,
    grip: 2.9,
    drift: 0.75,
    body: 'long',
  },
  {
    id: 'badger',
    name: 'Badger R',
    desc: 'Grips and launches — hairpin king',
    color: '#ffb62e',
    dark: '#a86f00',
    topSpeed: 570,
    accel: 520,
    grip: 4.1,
    drift: 0.4,
    body: 'stubby',
  },
];

// AI opponents: name, colour, body shape and a skill band (0..1).
export const RIVALS = [
  { name: 'VEX', color: '#c04df0', dark: '#6e1f96', body: 'wedge', skill: 0.92 },
  { name: 'JUNO', color: '#37d67a', dark: '#177a3e', body: 'long', skill: 0.86 },
  { name: 'ORIN', color: '#e8e8e8', dark: '#8a8a8a', body: 'stubby', skill: 0.8 },
  { name: 'KIP', color: '#ff7ad9', dark: '#a32e83', body: 'wedge', skill: 0.74 },
  { name: 'MARLOW', color: '#4dd8e6', dark: '#1d7d8a', body: 'long', skill: 0.68 },
];

export const PLAYER_COLOR = '#ff4d3d';
