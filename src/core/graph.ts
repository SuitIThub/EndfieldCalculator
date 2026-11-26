import type { GameDb, Plan, Recipe } from './types';

export interface PlanGraph {
  /** Aktive Rezepte (eins pro aufgelöstem Item, plus Felder/Kombis). */
  recipes: Recipe[];
  /** Alle Items, die im Modell bilanziert werden. */
  items: string[];
  /** Items, die importiert werden dürfen (Rohstoffgrenze, deklarierte Inputs, Items ohne Rezept). */
  boundary: Set<string>;
  /** Umgebungs-IDs, die von aktiven Rezepten verlangt werden. */
  envsUsed: string[];
  /** Hinweise (z. B. Items, die nur in einer anderen Region herstellbar sind). */
  notes: string[];
}

/** Rate pro Maschine und Minute: Outputs positiv, Inputs negativ. */
export function recipeRatesPerMin(r: Recipe): Map<string, number> {
  const per = 60 / r.seconds;
  const m = new Map<string, number>();
  for (const o of r.outputs) m.set(o.item, (m.get(o.item) ?? 0) + o.count * per);
  for (const i of r.inputs) m.set(i.item, (m.get(i.item) ?? 0) - i.count * per);
  return m;
}

/** Alle Rezepte, die in der Region des Plans verfügbar sind (inkl. eigener Rezepte). */
export function availableRecipes(db: GameDb, plan: Plan): Record<string, Recipe> {
  const pool: Record<string, Recipe> = {};
  for (const r of Object.values(db.recipes)) {
    const b = db.buildings[r.building];
    if (b && b.regions.length > 0 && !b.regions.includes(plan.region)) continue;
    pool[r.id] = r;
  }
  for (const r of plan.customRecipes) pool[r.id] = r;
  return pool;
}

/** Rezepte, die ein Item herstellen, in stabiler Reihenfolge. */
export function recipesProducing(pool: Record<string, Recipe>, item: string): Recipe[] {
  return Object.values(pool).filter((r) => r.outputs.some((o) => o.item === item));
}

/**
 * Standardrezept: vermeidet Rezepte, die das Item selbst oder ein Item weiter oben im Ast
 * verbrauchen (Kreislauf), Gebäude mit Malus (z. B. Behälter entleeren) und Umgebungsrezepte;
 * bei Gleichstand das erste.
 */
export function defaultRecipe(
  candidates: Recipe[],
  item: string,
  penalty: Record<string, number> = {},
  ancestors: Set<string> = new Set(),
): Recipe {
  const loops = (r: Recipe) => r.inputs.some((i) => i.item === item || ancestors.has(i.item));
  const score = (r: Recipe) => (loops(r) ? 100 : 0) + (penalty[r.building] ?? 0) + (r.env ? 2 : 0);
  return candidates.reduce((best, r) => (score(r) < score(best) ? r : best), candidates[0]);
}

/**
 * Löst den Plan baumförmig ab den Zielen auf: pro Item genau ein aktives Rezept,
 * Rohstoffgrenze und deklarierte Inputs beenden den Ast.
 */
export function collectGraph(
  db: GameDb,
  plan: Plan,
  extraRecipes: Recipe[] = [],
  forcedProducers: Record<string, Recipe> = {},
): PlanGraph {
  const pool = availableRecipes(db, plan);
  const declared = new Set<string>([...plan.boundary, ...plan.inputs.map((i) => i.item)]);
  const boundary = new Set<string>();
  const active = new Map<string, Recipe>();
  const items = new Set<string>();
  const visited = new Set<string>();
  const notes: string[] = [];
  const queue = plan.targets.map((t) => t.item);
  /** Items, die im Ast über einem Item liegen (für die Kreislauf-Vermeidung). */
  const ancestors = new Map<string, Set<string>>();

  const enqueueRecipe = (r: Recipe, forItem: string) => {
    const up = new Set(ancestors.get(forItem) ?? []).add(forItem);
    for (const s of [...r.inputs, ...(r.side ?? [])]) {
      const a = ancestors.get(s.item) ?? new Set<string>();
      for (const x of up) a.add(x);
      ancestors.set(s.item, a);
    }
    if (active.has(r.id)) return;
    active.set(r.id, r);
    for (const s of [...r.inputs, ...(r.side ?? [])]) queue.push(s.item);
    for (const o of r.outputs) items.add(o.item);
    if (r.env && db.envs[r.env]) queue.push(db.envs[r.env].gas);
  };

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (visited.has(item)) continue;
    visited.add(item);
    items.add(item);
    if (declared.has(item)) {
      boundary.add(item);
      continue;
    }
    const forced = forcedProducers[item];
    if (forced) {
      enqueueRecipe(forced, item);
      continue;
    }
    const candidates = recipesProducing(pool, item);
    if (candidates.length === 0) {
      boundary.add(item);
      if (recipesProducing(db.recipes, item).length > 0) {
        notes.push(`${db.items[item]?.name ?? item} ist in dieser Region nicht herstellbar und wird als Rohinput gerechnet.`);
      }
      continue;
    }
    const chosenId = plan.recipeChoice[item];
    const chosen = candidates.find((r) => r.id === chosenId) ?? defaultRecipe(candidates, item, db.recipePenalty, ancestors.get(item));
    enqueueRecipe(chosen, item);
  }
  for (const r of extraRecipes) {
    if (r.inputs.every((i) => items.has(i.item))) {
      active.set(r.id, r);
      for (const o of r.outputs) items.add(o.item);
    }
  }
  const envsUsed = [...new Set([...active.values()].map((r) => r.env).filter((e): e is string => !!e && !!db.envs[e]))];
  return { recipes: [...active.values()], items: [...items], boundary, envsUsed, notes };
}
