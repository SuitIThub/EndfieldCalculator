import { defaultForgeCfg, forgeFieldRecipe, xiragenId } from './forge';
import type { GameDb, Plan, Recipe } from './types';

export interface PlanGraph {
  /** Rezepte im Modell: festgelegte, sonst alle Varianten (der Solver wählt), plus Felder/Kombis. */
  recipes: Recipe[];
  /** Alle Items, die im Modell bilanziert werden. */
  items: string[];
  /** Items, die importiert werden dürfen (Rohstoffgrenze, deklarierte Inputs, Items ohne Rezept). */
  boundary: Set<string>;
  /** Umgebungs-IDs, die von Rezepten im Modell verlangt werden können. */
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
    if (!r.purity) {
      pool[r.id] = r;
      continue;
    }
    const item = r.outputs[0].item;
    const dep = plan.deposits?.[item];
    if (dep) {
      // Begrenzte Vorkommen: je Reinheit ein Rezept mit Obergrenze = Anzahl Vorkommen.
      for (const level of ['high', 'low'] as const) {
        pool[`${r.id}:${level}`] = { ...r, id: `${r.id}:${level}`, outputs: [{ item, count: r.purity[level] }], maxMachines: dep[level] ?? 0 };
      }
    } else {
      // Unbegrenzt: Rate nach der im Plan gewählten Reinheit (Standard: niedrig).
      pool[r.id] = { ...r, outputs: [{ item, count: r.purity[plan.purity?.[item] ?? 'low'] }] };
    }
  }
  for (const r of plan.customRecipes) pool[r.id] = r;
  return pool;
}

/** Rezepte, die ein Item herstellen, in stabiler Reihenfolge. */
export function recipesProducing(pool: Record<string, Recipe>, item: string): Recipe[] {
  return Object.values(pool).filter((r) => r.outputs.some((o) => o.item === item));
}

/**
 * Löst den Plan ab den Zielen auf. Festgelegte Items (Rezeptwahl, konfiguriertes Schmiedenfeld)
 * bekommen genau ihr Rezept; für alle anderen kommen sämtliche Varianten ins Modell – inklusive
 * eines Standard-Schmiedenfelds, wo eines das Item erzeugen kann. Der Solver wählt dann die
 * günstigste Kombination; produktive Kreisläufe (Samen ↔ Pflanze) werden so genutzt,
 * geschlossene Kreisläufe ohne Gewinn nie. Rohstoffgrenze und deklarierte Inputs beenden den Ast.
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
  const forgeAvailable = !db.buildings.item_port_magic_spawner_1 || (db.buildings.item_port_magic_spawner_1.regions ?? []).includes(plan.region);

  const addRecipe = (r: Recipe) => {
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
      addRecipe(forced);
      continue;
    }
    const candidates = recipesProducing(pool, item);
    const picked = candidates.find((r) => r.id === plan.recipeChoice[item]);
    if (picked) {
      addRecipe(picked);
      continue;
    }
    const forgeCfg = forgeAvailable ? defaultForgeCfg(db, item) : null;
    if (candidates.length === 0 && !forgeCfg) {
      boundary.add(item);
      if (recipesProducing(db.recipes, item).length > 0) {
        notes.push(`${db.items[item]?.name ?? item} ist in dieser Region nicht herstellbar und wird als Rohinput gerechnet.`);
      }
      continue;
    }
    for (const c of candidates) addRecipe(c);
    if (forgeCfg) addRecipe(forgeFieldRecipe(forgeCfg, xiragenId(db)));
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
