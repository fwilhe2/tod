// Ways to play. A mode decides which fight comes next on the rail and whether
// coffee buys a second chance; the rules of a fight are the same everywhere.
import { FIGHTS } from './levels.js';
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
  return [
    ...[0, 1, 2].map((stage) => draw(AREAS.filter((a) => a.stage === stage))),
    draw(FIGHTS.filter((f) => f.type === 'boss' && f.boss !== 'chancellor')),
  ];
}

// fight(i) is the i-th fight on the rail, undefined past the end
export function createRoute(mode, { startStage = 0, day } = {}) {
  if (mode === 'endless') return { start: 0, continues: false, fight: endlessFight };
  if (mode === 'daily') {
    const fights = dailyFights(day);
    return { start: 0, continues: false, fight: (i) => fights[i] };
  }
  return {
    start: FIGHTS.findIndex((f) => f.stage === startStage),
    continues: true,
    fight: (i) => FIGHTS[i],
  };
}
