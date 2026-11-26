import type { EnvDef, GameDb, Item, Phase, Plan, Recipe, Stack } from './types';
import { basePlan } from './plan';

/* eslint-disable @typescript-eslint/no-explicit-any */
type FixtureJson = any;

function stacks(o: Record<string, number> | undefined): Stack[] {
  return Object.entries(o ?? {}).map(([item, count]) => ({ item, count }));
}

export function guessPhase(id: string): Phase {
  if (/_gas$|gen$/.test(id)) return 'gas';
  if (/water|acid|sewage|liquid|solution/.test(id)) return 'liquid';
  return 'solid';
}

/** Wandelt das Referenz-Fixture in eine GameDb plus Pläne je Szenario um. */
export function loadFixture(json: FixtureJson): { db: GameDb; plans: Record<string, Plan>; expected: Record<string, any> } {
  const recipes: Record<string, Recipe> = {};
  const recipesByOutput: Record<string, string[]> = {};
  const items: Record<string, Item> = {};
  const touch = (id: string) => {
    items[id] ??= { id, name: id, phase: guessPhase(id) };
  };
  for (const [id, r] of Object.entries<any>(json.recipes)) {
    const rec: Recipe = {
      id,
      building: r.facility,
      seconds: r.cycle_s,
      inputs: stacks(r.inputs),
      outputs: stacks(r.outputs),
      side: stacks(r.side_per_min),
      kind: 'machine',
    };
    if (r.requires_env) rec.env = r.requires_env;
    if (r.activation_note) rec.sideNote = r.activation_note;
    recipes[id] = rec;
    for (const s of [...rec.inputs, ...rec.outputs, ...(rec.side ?? [])]) touch(s.item);
    for (const o of rec.outputs) (recipesByOutput[o.item] ??= []).push(id);
  }
  const envs: Record<string, EnvDef> = {};
  for (const [id, e] of Object.entries<any>(json.environments)) {
    envs[id] = { id, name: id, gas: e.gas, perUnitPerMin: e.per_unit_per_min };
    touch(e.gas);
  }
  const boundaryLine: string = json.meta.conventions.find((c: string) => c.startsWith('Rohstoffgrenze:'));
  const defaultBoundary = boundaryLine.replace('Rohstoffgrenze:', '').split(',').map((s) => s.trim());

  const db: GameDb = { items, buildings: {}, recipes, recipesByOutput, envs, defaultBoundary };
  const plans: Record<string, Plan> = {};
  const expected: Record<string, any> = {};
  for (const [name, sc] of Object.entries<any>(json.scenarios)) {
    const plan = basePlan(defaultBoundary);
    plan.targets = [{ item: json.meta.target.item, rate: json.meta.target.rate_per_min, mode: 'eq' }];
    plan.recipeChoice = { ...sc.recipe_choice };
    plan.envUnits = { ...sc.env_units };
    plans[name] = plan;
    expected[name] = sc.expected;
  }
  return { db, plans, expected };
}
