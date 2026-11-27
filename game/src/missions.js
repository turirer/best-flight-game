// The five courier runs, in order. Each is a route of gold rings to thread
// and a destination strip to land on; later runs add cargo weight, dusk and
// night light, and a gusty crosswind. Ring positions are hand-placed over
// the archipelago from world.js; `heading` is the direction of travel as
// the pilot crosses the ring, which orients it in the renderer.

/** One ring: centre, radius, and the heading flown through it. */
function ring(x, y, z, heading, r = 10) {
  return { x, y, z, heading, r, passed: false };
}

export const MISSIONS = [
  {
    id: 'first-flight',
    name: '1 · First Flight',
    sub: 'A gentle loop over Haven Isle',
    briefing:
      'Welcome to Skyhaven Courier. Take off from Haven Field, thread the five gold rings around the island, then come back and land where you started. Keep an eye on the speed tape: below 50 km/h the wing stops flying.',
    from: 'haven',
    to: 'haven',
    fuel: 100,
    par: 150,
    cargo: false,
    wind: { x: 0, z: 0, gust: 0 },
    timeOfDay: 'day',
    rings: [
      ring(0, 85, -250, 0),
      ring(420, 95, -620, 0.85),
      ring(760, 80, -250, 2.4),
      ring(560, 90, 260, -2.77),
      ring(120, 75, 620, -2.26),
    ],
  },
  {
    id: 'cargo-gull',
    name: '2 · Cargo for Gull Rock',
    sub: 'Mail sacks aboard — she flies heavy',
    briefing:
      'Gull Rock is waiting on its mail. The sacks in the belly pod make the Kestrel sluggish: she stalls sooner and turns wider, so give yourself room. Three rings mark the sea lane west, then put her down on the Gull Rock strip.',
    from: 'haven',
    to: 'gull',
    fuel: 100,
    par: 210,
    cargo: true,
    wind: { x: 1.5, z: 0, gust: 0.6 },
    timeOfDay: 'day',
    rings: [
      ring(-260, 100, -380, -0.31),
      ring(-700, 110, -700, -0.94),
      ring(-1080, 105, -860, -1.17),
    ],
  },
  {
    id: 'canyon-thread',
    name: '3 · Canyon Thread',
    sub: 'Low rings along Ember Peak at dusk',
    briefing:
      'The Palm Cay ferry is broken and the medicine chest goes by air. The rings run low along Ember Peak\'s shoulder in the evening light — stay off the rock, keep your speed up, and land at Palm Cay before dark.',
    from: 'haven',
    to: 'palm',
    fuel: 95,
    par: 240,
    cargo: true,
    wind: { x: 0, z: -1.5, gust: 1.2 },
    timeOfDay: 'dusk',
    rings: [
      ring(480, 70, -500, 0.48, 9),
      ring(900, 62, -950, 0.75, 9),
      ring(1120, 64, -1400, 0.45, 9),
      ring(1050, 95, -1650, -0.27, 9),
      ring(1250, 60, -1050, 2.82, 9),
    ],
  },
  {
    id: 'storm-mail',
    name: '4 · Storm Mail',
    sub: 'North Reef in a gusty blow',
    briefing:
      'A front is coming down on North Reef and the mail has to beat it. Expect gusts shoving you sideways and a crosswind on final. Fly the rings, then crab into the wind and set her down at North Reef.',
    from: 'haven',
    to: 'reef',
    fuel: 100,
    par: 300,
    cargo: false,
    wind: { x: 5, z: 2, gust: 3.2 },
    timeOfDay: 'dusk',
    rings: [
      ring(-180, 110, -700, -0.16),
      ring(-420, 120, -1300, -0.38),
      ring(-520, 105, -1750, -0.22),
      ring(-545, 80, -1980, -0.11),
    ],
  },
  {
    id: 'night-mail',
    name: '5 · Night Mail',
    sub: 'The long way home, by lamplight',
    briefing:
      'The last run of the day: Gull Rock and back in the dark, on a tight tank. The rings and strips are lit; everything else is guesswork and instruments. Fly the gauges, watch the fuel, and bring her home to Haven Field.',
    from: 'haven',
    to: 'haven',
    fuel: 78,
    par: 420,
    cargo: true,
    wind: { x: 1, z: 1, gust: 1 },
    timeOfDay: 'night',
    rings: [
      ring(-400, 110, -500, -0.41),
      ring(-950, 115, -800, -1.07),
      ring(-1250, 130, -1080, -0.82),
      ring(-700, 115, -1250, 1.27),
      ring(-150, 100, -600, 2.44),
      ring(80, 80, -80, 2.72),
    ],
  },
];

/** A fresh, un-passed copy of a mission's rings for one attempt. */
export function freshRings(mission) {
  return mission.rings.map((r) => ({ ...r, passed: false }));
}
