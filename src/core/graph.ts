import { defaultForgeCfg, forgeFieldRecipe, xiragenId } from './forge';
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
 * Items, die sich aus der Rohstoffgrenze herstellen lassen, ohne eines der `forbidden`-Items
 * zu benutzen (Fixpunkt über alle Rezepte). Items ohne Rezept gelten als Rohstoff.
 */
export function groundedItems(pool: Recipe[], declared: Set<string>, forbidden: Set<string>): Set<string> {
  const producible = new Set(pool.flatMap((r) => r.outputs.map((o) => o.item)));
  const grounded = new Set<string>();
  for (const d of declared) if (!forbidden.has(d)) grounded.add(d);
  for (const r of pool) for (const i of r.inputs) if (!producible.has(i.item) && !forbidden.has(i.item)) grounded.add(i.item);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of pool) {
      if (!r.inputs.every((i) => grounded.has(i.item))) continue;
      for (const o of r.outputs) {
        if (!forbidden.has(o.item) && !grounded.has(o.item)) {
          grounded.add(o.item);
          changed = true;
        }
      }
    }
  }
  return grounded;
}

/**
 * Standardrezept: meidet Rezepte, deren Zutaten sich nur über das Item selbst oder ein Item weiter
 * oben im Ast herstellen lassen (geschlossener Kreislauf), Gebäude mit Malus (z. B. Behälter entleeren)
 * und Umgebungsrezepte; bei Gleichstand das erste.
 */
export function defaultRecipe(
  candidates: Recipe[],
  item: string,
  penalty: Record<string, number> = {},
  ancestors: Set<string> = new Set(),
  grounded?: Set<string>,
): Recipe {
  return candidates.reduce((best, r) => (recipeScore(r, item, penalty, ancestors, grounded) < recipeScore(best, item, penalty, ancestors, grounded) ? r : best), candidates[0]);
}

/** Bewertung für die automatische Rezeptwahl (niedriger = besser); ≥ 1000 = geschlossener Kreislauf. */
export function recipeScore(r: Recipe, item: string, penalty: Record<string, number>, ancestors: Set<string>, grounded?: Set<string>): number {
  const loops = r.inputs.some((i) => i.item === item || ancestors.has(i.item));
  const ungrounded = !!grounded && r.inputs.some((i) => !grounded.has(i.item));
  return (ungrounded ? 1000 : 0) + (loops ? 100 : 0) + (penalty[r.building] ?? 0) + (r.env ? 2 : 0);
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
  // Schmiedenfelder zählen für die Kreislauf-Prüfung als Quelle.
  const forgePseudo: Recipe[] = (db.forgeConversions ?? []).map((c) => ({
    id: `forge?${c.to}`,
    building: 'forge',
    seconds: 10,
    inputs: [{ item: c.from, count: 1 }],
    outputs: [{ item: c.to, count: 1 }],
  }));
  const groundingPool = [...Object.values(pool), ...Object.values(forcedProducers), ...forgePseudo];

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
    const picked = candidates.find((r) => r.id === chosenId);
    if (picked) {
      enqueueRecipe(picked, item);
      continue;
    }
    const up = ancestors.get(item) ?? new Set<string>();
    const forgeCfg = defaultForgeCfg(db, item);
    const grounded = candidates.length > 1 || forgeCfg ? groundedItems(groundingPool, declared, new Set(up).add(item)) : undefined;
    const best = defaultRecipe(candidates, item, db.recipePenalty, up, grounded);
    // Nur über einen Kreislauf herstellbar, aber per Schmiedenfeld erzeugbar → Standardfeld.
    if (forgeCfg && recipeScore(best, item, db.recipePenalty ?? {}, up, grounded) >= 1000 && grounded?.has(forgeCfg.from)) {
      enqueueRecipe(forgeFieldRecipe(forgeCfg, xiragenId(db)), item);
      continue;
    }
    enqueueRecipe(best, item);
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
