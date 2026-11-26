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
    if (total <= EPS) return [{ item, rate, kind: 'missing', children: [] }];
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

  return targets.flatMap((t) => expand(t, result.outputs[t] ?? 0, new Set()));
}
