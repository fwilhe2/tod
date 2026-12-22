// Ways to play. A mode decides which fight comes next on the rail, where you may
// turn off it, and whether coffee buys a second chance; the rules of a fight are the same everywhere.
import { FIGHTS, PLACES, detour } from './levels.js';
import { seededRandom } from './rng.js';

export const MODE_ORDER = ['campaign', 'endless', 'daily'];

const AREAS = FIGHTS.filter((f) => f.type === 'area');

// The nine districts over and over. Every lap adds longer words, faster
// ghouls and one more of them at a time.
export function endlessFight(i) {
  const area = AREAS[i % AREAS.length];
  const lap = Math.floor(i / AREAS.length);
  return {
    ...area,
    tier: area.tier + lap, // pickWord clamps this
    simult: Math.min(6, area.simult + lap),
    count: area.count + lap * 2,
    speed: area.speed.map((v) => v * (1 + lap * 0.15)),
  };
}

// Three districts of rising difficulty and a boss, drawn by the calendar. The
// Chancellor sits it out: his question belongs to the campaign's ending.
export function dailyFights(day) {
  const rng = seededRandom(day, 'route');
  const draw = (list) => list[Math.floor(rng() * list.length)];
  const fights = [
    ...[0, 1, 2].map((stage) => draw(AREAS.filter((a) => a.stage === stage))),
    draw(FIGHTS.filter((f) => f.type === 'boss' && f.boss !== 'chancellor')),
  ];
  // everybody takes the same turning, too
  const place = Object.keys(PLACES)[Math.floor(seededRandom(day, 'detour')() * 3)];
  fights[1] = detour(fights[1], place);
  return fights;
}

// Turnings: two places that have not had a visit yet, or not for the longest
// time. choose() makes the i-th fight take place there.
function turnings(fight, isJunction) {
  const chosen = new Map(), seen = new Map();
  return {
    fight: (i) => (chosen.has(i) ? detour(fight(i), chosen.get(i)) : fight(i)),
    turnings(i) {
      if (chosen.has(i) || !fight(i) || !isJunction(i)) return null;
      return Object.keys(PLACES).map((place) => [place, (seen.get(place) ?? -1) + Math.random()])
        .sort((a, b) => a[1] - b[1]).slice(0, 2).map(([place]) => place);
    },
    choose(i, place) {
      chosen.set(i, place);
      seen.set(place, i);
    },
  };
}

// What the machine plays while nobody does: a programme without an end, to be
// watched. A street, somewhere indoors, another street, a boss, and so on;
// nothing comes back before all of its kind have had their turn. Every fight
// lasts for `scene` seconds, however many ghouls that takes (see show.js).
const PROGRAMME = ['street', 'place', 'street', 'boss'];

export function demoFights(rng = Math.random) {
  const bag = (list) => {
    let left = [];
    return (unlike = () => false) => {
      if (!left.length) left = [...list];
      const fresh = left.filter((x) => !unlike(x)), from = fresh.length ? fresh : left;
      const x = from[Math.floor(rng() * from.length)];
      left.splice(left.indexOf(x), 1);
      return x;
    };
  };
  const areas = bag(AREAS), places = bag(Object.keys(PLACES)), bosses = bag(FIGHTS.filter((f) => f.type === 'boss'));
  const fights = [];
  return (i) => {
    while (fights.length <= i) {
      const what = PROGRAMME[fights.length % PROGRAMME.length], before = fights.at(-1);
      if (what === 'boss') { fights.push(bosses()); continue; }
      const area = areas((a) => a.stage === before?.stage);
      const fight = { ...area, scene: 80, count: 999, pickups: 4 };
      fights.push(what === 'place' ? detour(fight, places()) : { ...fight, storm: rng() < 0.35 });
    }
    return fights[i];
  };
}

// fight(i) is the i-th fight on the rail, undefined past the end; turnings(i)
// are the places you can have it in instead, null where there is no choice
export function createRoute(mode, { startStage = 0, day } = {}) {
  if (mode === 'endless') return { start: 0, continues: false, ...turnings(endlessFight, (i) => i % 3 === 1) };
  if (mode === 'demo') return { start: 0, continues: false, fight: demoFights(), turnings: () => null };
  if (mode === 'daily') {
    const fights = dailyFights(day);
    return { start: 0, continues: false, fight: (i) => fights[i], turnings: () => null };
  }
  return {
    start: FIGHTS.findIndex((f) => f.stage === startStage),
    continues: true,
    ...turnings((i) => FIGHTS[i], (i) => FIGHTS[i].type === 'area' && FIGHTS[i].area === 1),
  };
}
