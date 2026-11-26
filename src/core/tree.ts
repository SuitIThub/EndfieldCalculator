import type { Result } from './types';

export interface TreeNode {
  item: string;
  /** Bedarf an dieser Stelle, pro Minute. */
  rate: number;
  recipe?: string;
  /** Anteilige Maschinenzahl für diesen Ast. */
  machines?: number;
  kind: 'produced' | 'raw' | 'input' | 'cycle' | 'missing';
  children: TreeNode[];
  /** Zusatzwurzel: Kette, die nur Aktivierung oder Umgebungsgas versorgt. */
  label?: 'Aktivierung' | 'Umgebung';
}

const EPS = 1e-9;

/** Ergebnis → Produktionsbaum ab den Zielen; Kreisläufe enden als 'cycle'-Knoten. */
export function buildTree(result: Result, targets: string[], declaredInputs: string[] = []): TreeNode[] {
  const boundary = new Set(result.boundary);
  const declared = new Set(declaredInputs);

  const producers = (item: string) =>
    Object.entries(result.flows).filter(([, f]) => (f[item] ?? 0) > EPS);

  const expand = (item: string, rate: number, path: Set<string>): TreeNode[] => {
    if (path.has(item)) return [{ item, rate, kind: 'cycle', children: [] }];
    if (boundary.has(item)) return [{ item, rate, kind: declared.has(item) ? 'input' : 'raw', children: [] }];
    const prods = producers(item);
    const total = prods.reduce((a, [, f]) => a + f[item], 0);
    const short = result.shortage[item] ?? 0;
    if (total <= EPS) {
      // Aktives Rezept ohne Durchsatz (z. B. geschlossener Kreislauf): Kette trotzdem zeigen.
      const r = Object.values(result.recipes).find((x) => x.outputs.some((o) => o.item === item));
      const out = r?.outputs.find((o) => o.item === item);
      if (!r || !out) return [{ item, rate, kind: 'missing', children: [] }];
      const next = new Set(path).add(item);
      const children = r.inputs.flatMap((i) => expand(i.item, (rate * i.count) / out.count, next));
      return [{ item, rate, recipe: r.id, machines: 0, kind: 'missing', children }];
    }
    // Versorgung = Produktion + Mangel; der Mangelanteil wird als eigener Knoten gezeigt.
    const supply = total + short;
    const next = new Set(path).add(item);
    const missing: TreeNode[] = short > EPS ? [{ item, rate: (rate * short) / supply, kind: 'missing', children: [] }] : [];
    return [...prods.map(([rid, f]): TreeNode => {
      const share = (rate * f[item]) / supply;
      const scale = share / f[item];
      const children = Object.entries(f)
        .filter(([, v]) => v < -EPS)
        .flatMap(([inp, v]) => expand(inp, -v * scale, next));
      return { item, rate: share, recipe: rid, machines: result.machines[rid].exact * scale, kind: 'produced', children };
    }), ...missing];
  };

  const roots = targets.flatMap((t) => expand(t, result.outputs[t] ?? 0, new Set()));
  // In der Kette hergestellte Aktivierungs- und Umgebungsgüter als eigene Wurzeln zeigen.
  const extra = (o: Record<string, number>, label: 'Aktivierung' | 'Umgebung') =>
    Object.entries(o)
      .filter(([item, v]) => v > EPS && !boundary.has(item))
      .flatMap(([item, v]) => expand(item, v, new Set()).map((n) => ({ ...n, label })));
  return [...roots, ...extra(result.side, 'Aktivierung'), ...extra(result.envGas, 'Umgebung')];
}
