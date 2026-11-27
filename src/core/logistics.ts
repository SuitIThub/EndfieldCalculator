import type { GameDb, Phase, Recipe, Result } from './types';
import { guessPhase } from './fixture';

export interface LaneInfo {
  item: string;
  /** 'return' = Rücklauf unumgewandelter Items am Schmiedenfeld. */
  dir: 'in' | 'out' | 'return';
  rate: number;
  phase: Phase;
  lanes: number;
  utilization: number;
  splitters: number;
  mergers: number;
}

export interface ControllerHint {
  item: string;
  target: number;
  settings: number[];
  deviation: number;
}

export interface GroupLogistics {
  unit: string;
  prod: string;
  recipe: string;
  machines: number;
  lanes: LaneInfo[];
  controllers: ControllerHint[];
}

const EPS = 1e-6;
export const BELT_PER_MIN = 30;
export const PIPE_PER_MIN = 120;
const CONTROLLER_STEP = 6;
const CONTROLLER_MAX = 30;

export function laneCapacity(phase: Phase): number {
  return phase === 'solid' ? BELT_PER_MIN : PIPE_PER_MIN;
}

/** Maschinen möglichst gleichmäßig auf Lanes verteilen. */
function perLane(machines: number, lanes: number): number[] {
  const base = Math.floor(machines / lanes);
  const extra = machines % lanes;
  return Array.from({ length: lanes }, (_, i) => base + (i < extra ? 1 : 0));
}

/** Splitter (1→3) je Lane, um m Maschinen zu versorgen: ⌈(m−1)/2⌉. */
export function splittersFor(machines: number, lanes: number): number {
  return perLane(machines, lanes).reduce((a, m) => a + (m > 1 ? Math.ceil((m - 1) / 2) : 0), 0);
}

/** Merger (4→1) je Lane, um m Maschinen zusammenzuführen: ⌈(m−1)/3⌉. */
export function mergersFor(machines: number, lanes: number): number {
  return perLane(machines, lanes).reduce((a, m) => a + (m > 1 ? Math.ceil((m - 1) / 3) : 0), 0);
}

/** Controller-Einstellungen (6er-Schritte, max. 30/min je Controller), aufgerundet. */
export function controllerSettings(rate: number): { settings: number[]; deviation: number } {
  if (rate <= EPS) return { settings: [], deviation: 0 };
  const settings: number[] = [];
  let rest = rate;
  while (rest > CONTROLLER_MAX + EPS) {
    settings.push(CONTROLLER_MAX);
    rest -= CONTROLLER_MAX;
  }
  settings.push(Math.min(CONTROLLER_MAX, Math.ceil(rest / CONTROLLER_STEP - EPS) * CONTROLLER_STEP));
  const total = settings.reduce((a, b) => a + b, 0);
  return { settings, deviation: Math.round((total - rate) * 1e6) / 1e6 };
}

/** Bänder/Rohre einer Maschinengruppe (oder eines Anteils davon) aus ihren Flüssen. */
export function lanesFor(db: GameDb, recipe: Recipe | undefined, flow: Record<string, number>, machines: number, exact: number, fraction = 1): LaneInfo[] {
  const phaseOf = (id: string): Phase => db.items[id]?.phase ?? guessPhase(id);
  const lanes: LaneInfo[] = Object.entries(flow)
    .filter(([, v]) => Math.abs(v * fraction) > EPS)
    .map(([item, v]) => {
      const phase = phaseOf(item);
      const rate = Math.abs(v * fraction);
      const cap = laneCapacity(phase);
      const n = Math.max(1, Math.ceil(rate / cap - EPS));
      const dir: LaneInfo['dir'] = v < 0 ? 'in' : 'out';
      return {
        item,
        dir,
        rate,
        phase,
        lanes: n,
        utilization: rate / (n * cap),
        splitters: dir === 'in' && phase === 'solid' ? splittersFor(machines, n) : 0,
        mergers: dir === 'out' && phase === 'solid' ? mergersFor(machines, n) : 0,
      };
    });
  if (recipe?.forge && recipe.forge.returnPerMin > EPS) {
    const rate = recipe.forge.returnPerMin * exact * fraction;
    const n = Math.max(1, Math.ceil(rate / BELT_PER_MIN - EPS));
    lanes.push({ item: recipe.inputs[0].item, dir: 'return', rate, phase: 'solid', lanes: n, utilization: rate / (n * BELT_PER_MIN), splitters: 0, mergers: 0 });
  }
  return lanes;
}

/** Bänder/Rohre, Splitter, Merger und Controller-Hinweise je Maschinengruppe (Rezept an einer Produktion). */
export function groupLogistics(db: GameDb, result: Result): GroupLogistics[] {
  const groups: GroupLogistics[] = Object.values(result.units).map((u) => ({
    unit: u.key,
    prod: u.prod,
    recipe: u.recipe,
    machines: u.build,
    lanes: lanesFor(db, result.recipes[u.recipe], u.flow, u.build, u.exact),
    controllers: [],
  }));

  // Controller: eine Produktion speist Maschinen UND eine unbegrenzte Senke (Ziel/Überschuss).
  // Ohne Begrenzung würde die Senke den Maschinen Material wegnehmen.
  const seen = new Set<string>();
  for (const g of groups) {
    const p = result.productions[g.prod];
    if (!p || seen.has(p.key)) continue;
    const lane = g.lanes.find((l) => l.dir === 'out' && l.item === p.item);
    if (!lane || lane.phase !== 'solid') continue;
    seen.add(p.key);
    const links = result.links.filter((l) => l.supplier === p.key && l.kind !== 'byproduct');
    const consumed = links.some((l) => l.kind !== 'target');
    const sink = links.filter((l) => l.kind === 'target').reduce((a, l) => a + l.rate, 0) + p.surplus;
    if (consumed && sink > EPS) g.controllers.push({ item: p.item, target: sink, ...controllerSettings(sink) });
  }
  return groups;
}
