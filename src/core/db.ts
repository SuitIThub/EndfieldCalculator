import game from '../data/game.json';
import overrides from '../data/overrides.json';
import type { Building, EnvDef, ForgeConversion, GameDb, Item, Recipe, Stack } from './types';

interface GameJson {
  items: Item[];
  buildings: (Omit<Building, 'crucible'> & { desc?: string; icon?: string })[];
  recipes: Recipe[];
  forge: { from: string; to: string; iconId: string; tiers: number[] }[];
}

interface EnvRecipeRule {
  env: string;
  building: string;
  inputs?: Record<string, number>;
  outputs?: Record<string, number>;
}

const matches = (stacks: Stack[], rule?: Record<string, number>) =>
  !rule || Object.entries(rule).every(([item, count]) => stacks.some((s) => s.item === item && s.count === count));

/** Baut die Spieldatenbank aus game.json (Scraper) + overrides.json (Handpflege). */
export function loadDb(): GameDb {
  const g = game as unknown as GameJson;
  const ov = overrides as unknown as {
    activation: { building: string; item: string; perMinute: number }[];
    envs: EnvDef[];
    envRecipes: EnvRecipeRule[];
    crucibles: Record<string, 'basic' | 'advanced'>;
    defaultBoundaryCategories: string[];
    defaultBoundary: string[];
    forge: { fieldByIcon: Record<string, 'L' | 'T' | 'E'> };
    customRecipes: Recipe[];
    defaultPenalty: Record<string, number>;
    extraction: { item: string; building: string; perMinute?: number; purity?: { low: number; high: number }; side?: Stack[]; assumption?: string }[];
  };

  const items: Record<string, Item> = {};
  for (const i of g.items) items[i.id] = i;

  const buildings: Record<string, Building> = {};
  for (const b of g.buildings) {
    buildings[b.id] = { id: b.id, name: b.name, regions: b.regions, ...(b.icon ? { icon: b.icon } : {}), ...(b.desc ? { desc: b.desc } : {}) };
    const c = ov.crucibles[b.id];
    if (c) buildings[b.id].crucible = c;
  }

  const recipes: Record<string, Recipe> = {};
  const recipesByOutput: Record<string, string[]> = {};
  for (const src of [...g.recipes, ...ov.customRecipes]) {
    const r: Recipe = { ...src, kind: src.kind ?? 'machine' };
    const side = ov.activation.filter((a) => a.building === r.building).map((a) => ({ item: a.item, count: a.perMinute }));
    if (side.length) r.side = side;
    const env = ov.envRecipes.find((e) => e.building === r.building && matches(r.inputs, e.inputs) && matches(r.outputs, e.outputs));
    if (env) r.env = env.env;
    recipes[r.id] = r;
    for (const o of r.outputs) (recipesByOutput[o.item] ??= []).push(r.id);
  }

  // Abbau: Rezepte ohne Input (Pumpen, Mining Rigs, Gas Extractor), 1 Zyklus = 1 Minute.
  for (const e of ov.extraction ?? []) {
    const r: Recipe = {
      id: `extract:${e.item}`,
      building: e.building,
      seconds: 60,
      inputs: [],
      outputs: [{ item: e.item, count: e.perMinute ?? e.purity?.low ?? 0 }],
      kind: 'extraction',
      ...(e.purity ? { purity: e.purity } : {}),
      ...(e.side?.length ? { side: e.side } : {}),
      ...(e.assumption ? { assumption: e.assumption } : {}),
    };
    recipes[r.id] = r;
    (recipesByOutput[e.item] ??= []).push(r.id);
  }

  const envs: Record<string, EnvDef> = {};
  for (const e of ov.envs) envs[e.id] = e;

  const cats = new Set(ov.defaultBoundaryCategories);
  const defaultBoundary = [...new Set([...g.items.filter((i) => i.category && cats.has(i.category)).map((i) => i.id), ...ov.defaultBoundary])];

  const forgeConversions: ForgeConversion[] = g.forge.map((f) => ({ from: f.from, to: f.to, field: ov.forge.fieldByIcon[f.iconId], tiers: f.tiers }));

  return { items, buildings, recipes, recipesByOutput, envs, defaultBoundary, forgeConversions, recipePenalty: ov.defaultPenalty };
}
