import type { LinkResult, Recipe, Result } from './types';

export type Section = 'main' | 'activation' | 'env';

export interface TreeNode {
  item: string;
  /** Bedarf an dieser Stelle, pro Minute. */
  rate: number;
  /** Rezept-ID (bei 'produced'). */
  recipe?: string;
  /** Maschinengruppe (Unit-Key) bei 'produced'. */
  unit?: string;
  /** Produktion, die diese Stelle beliefert. */
  prod?: string;
  /** Stelle im Baum (Location-Key); Konfiguration hängt an der Produktion dieser Stelle. */
  loc?: string;
  /** Anteilige Maschinenzahl für diesen Ast. */
  machines?: number;
  /** Davon in einen Kreislauf zurück (pro Minute). */
  cycle?: number;
  /** Davon Überschuss (pro Minute), der nicht verbraucht wird. */
  surplus?: number;
  /** Anteil an der Maschinengruppe (0..1), für anteilige Logistik und Aktivierung. */
  fraction?: number;
  kind: 'produced' | 'raw' | 'input' | 'cycle' | 'missing' | 'byproduct';
  /** Bei 'byproduct': liefernde Produktion oder 'pool'. */
  source?: string;
  /** Gruppen-Index (plan.groups), wenn die Produktion mit anderen Stellen geteilt wird. */
  group?: number;
  children: TreeNode[];
  /** Zusatzwurzel: Kette, die nur Aktivierung oder Umgebungsgas versorgt. */
  label?: 'Activation' | 'Environment';
}

const EPS = 1e-9;

/** Ergebnis → Produktionsbaum je Stelle; Kreisläufe enden als 'cycle'-Knoten. */
export function buildTree(result: Result, targets: string[], declaredInputs: string[] = []): TreeNode[] {
  const declared = new Set(declaredInputs);
  const inputs = new Map<string, LinkResult[]>();
  const inflows = new Map<string, LinkResult[]>();
  const locRate = new Map<string, number>();
  /** Bedarf aus Kreisläufen (Rückkanten) je liefernder Produktion. */
  const cycleDemand = new Map<string, number>();
  for (const l of result.links) {
    if (l.kind === 'input' || l.kind === 'cycle') (inputs.get(l.consumer) ?? inputs.set(l.consumer, []).get(l.consumer)!).push(l);
    if (l.kind === 'byproduct') (inflows.get(l.consumer) ?? inflows.set(l.consumer, []).get(l.consumer)!).push(l);
    if (l.loc) locRate.set(l.loc, (locRate.get(l.loc) ?? 0) + l.rate);
    if (l.kind === 'cycle') cycleDemand.set(l.supplier, (cycleDemand.get(l.supplier) ?? 0) + l.rate);
  }

  const expand = (loc: string | undefined, pk: string, item: string, rate: number, path: Set<string>): TreeNode[] => {
    const P = result.productions[pk];
    const base = { item, rate, prod: pk, ...(loc ? { loc } : {}), ...(P?.group !== undefined ? { group: P.group } : {}) };
    if (!P) return [{ ...base, kind: 'missing', children: [] }];
    if (path.has(pk)) return [{ ...base, kind: 'cycle', children: [] }];
    const supply = P.produced + P.imported + P.inflow + P.fromPool + P.shortage;
    // Überschuss der Produktion zeigt die erste Stelle mit, damit alle laufenden Maschinen sichtbar sind.
    const first = !P.boundary && loc === P.locations[0];
    const surplus = first ? P.surplus : 0;
    // Kreislauf-Rückfluss (z. B. Pflanzen für die eigenen Samen) zählt ebenfalls an der ersten Stelle.
    const cycle = first ? (cycleDemand.get(pk) ?? 0) : 0;
    const part = (v: number) => (supply > EPS ? ((rate + surplus + cycle) * v) / supply : 0);
    const next = new Set(path).add(pk);
    const nodes: TreeNode[] = [];
    if (P.boundary) {
      const imp = supply > EPS ? part(P.imported) : rate;
      if (imp > EPS || supply <= EPS) nodes.push({ ...base, rate: imp, kind: declared.has(item) ? 'input' : 'raw', children: [] });
    }
    for (const uk of P.units) {
      const u = result.units[uk];
      const out = u.flow[item] ?? 0;
      if (out <= EPS) continue;
      const share = part(out);
      const scale = share / out;
      const children = (inputs.get(pk) ?? [])
        .filter((l) => (u.flow[l.item] ?? 0) < -EPS)
        .flatMap((l) => expand(l.loc, l.supplier, l.item, -u.flow[l.item] * scale, next));
      const extra = supply > EPS ? (surplus * out) / supply : 0;
      const loop = supply > EPS ? (cycle * out) / supply : 0;
      nodes.push({
        ...base,
        rate: share,
        ...(extra > EPS ? { surplus: extra } : {}),
        ...(loop > EPS ? { cycle: loop } : {}),
        recipe: u.recipe,
        unit: uk,
        machines: u.exact * scale,
        fraction: scale,
        kind: 'produced',
        children,
      });
    }
    if (!P.boundary && P.units.length === 0 && supply <= EPS) nodes.push({ ...base, kind: 'missing', children: [] });
    for (const l of inflows.get(pk) ?? []) {
      const v = part(l.rate);
      if (v > EPS) nodes.push({ ...base, rate: v, kind: 'byproduct', source: l.supplier, children: [] });
    }
    if (P.fromPool > EPS) nodes.push({ ...base, rate: part(P.fromPool), kind: 'byproduct', source: 'pool', children: [] });
    if (P.shortage > EPS) nodes.push({ ...base, rate: part(P.shortage), kind: 'missing', children: [] });
    return nodes;
  };

  const root = (loc: string, item: string, label?: TreeNode['label']) => {
    const pk = result.locations[loc];
    if (!pk) return [];
    const rate = locRate.get(loc) ?? 0;
    return expand(loc, pk, item, rate, new Set()).map((n) => (label ? { ...n, label } : n));
  };
  const extra = (prefix: string, label: TreeNode['label']) =>
    Object.keys(result.locations)
      .filter((loc) => loc.startsWith(prefix) && !loc.includes('>') && (locRate.get(loc) ?? 0) > EPS)
      .sort()
      .flatMap((loc) => root(loc, result.productions[result.locations[loc]].item, label));
  return [...targets.flatMap((t) => root(`T:${t}`, t)), ...extra('A:', 'Activation'), ...extra('U:', 'Environment')];
}

/** Lesbarer Pfad einer Stelle, z. B. „Ziel › Pyrrolite › Cuprium“. */
export function locationPath(loc: string, name: (item: string) => string): string {
  const [head, ...rest] = loc.split('>');
  const [prefix, rootItem] = [head.slice(0, 1), head.slice(2)];
  const start = prefix === 'A' ? 'Activation' : prefix === 'U' ? 'Environment' : 'Target';
  return [start, name(rootItem), ...rest.map(name)].join(' › ');
}

/** Eingänge eines Rezepts, die diese Kette weiter oben selbst herstellt (geschlossener Kreislauf an dieser Stelle). */
export function loopInputs(loc: string, recipe: Recipe): string[] {
  const [head, ...rest] = loc.split('>');
  const above = new Set([head.slice(2), ...rest.slice(0, -1)]);
  return recipe.inputs.map((i) => i.item).filter((it) => above.has(it));
}
