import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { basePlan } from '../src/core/plan';
import { availableRecipes } from '../src/core/graph';
import type { Recipe } from '../src/core/types';

const db = loadDb();
const find = (pred: (r: Recipe) => boolean) => Object.values(db.recipes).find(pred);
const has = (xs: { item: string; count: number }[], item: string, count?: number) =>
  xs.some((s) => s.item === item && (count === undefined || s.count === count));

test('refining recipe from source exists', () => {
  const r = find((r) => r.building === 'item_port_furnance_1' && has(r.inputs, 'item_copper_ore') && has(r.outputs, 'item_copper_nugget'));
  expect(r).toBeDefined();
  expect(has(r!.outputs, 'item_liquid_sewage', 1)).toBe(true);
});

test('activation overrides are applied', () => {
  const r = find((r) => r.building === 'item_port_phase_trans_2')!;
  expect(r.side).toEqual([{ item: 'item_gas_xiranite', count: 6 }]);
  const f = find((r) => r.building === 'item_port_phase_trans_1')!;
  expect(f.side).toEqual([{ item: 'item_liquid_xiranite', count: 6 }]);
});

test('environment recipes are tagged', () => {
  const purify = Object.values(db.recipes).filter((r) => r.building === 'item_port_liquid_purifier_1' && has(r.outputs, 'item_gas_copper_enr'));
  expect(purify.map((r) => r.env ?? null).sort()).toEqual(['stable', null].sort());
  expect(find((r) => has(r.outputs, 'item_gas_copper_enr2') && r.building === 'item_port_gas_reactor_1')!.env).toBe('acrid');
  expect(db.envs.stable.gas).toBe('item_gas_inert');
});

test('crucibles and regions', () => {
  expect(db.buildings.item_port_mix_pool_2.crucible).toBe('advanced');
  expect(db.buildings.item_port_mix_pool_1.crucible).toBe('basic');
  const v4 = availableRecipes(db, { ...basePlan(), region: 'valley4' });
  expect(Object.values(v4).some((r) => r.building === 'item_port_mix_pool_1')).toBe(false);
  expect(Object.values(v4).some((r) => r.building === 'item_port_furnance_1')).toBe(true);
});

test('default boundary includes pumped liquids and ores (plants are farmed)', () => {
  for (const id of ['item_liquid_water', 'item_liquid_acid', 'item_copper_ore', 'item_gas_inert', 'item_gas_xiranite']) {
    expect(db.defaultBoundary).toContain(id);
  }
});

test('forge conversions come from source tiers', () => {
  expect(db.forgeConversions).toContainEqual({ from: 'item_copper_nugget', to: 'item_copper_ming', field: 'L', tiers: [20, 40, 60, 100] });
  expect(db.forgeConversions).toContainEqual({ from: 'item_copper_nugget', to: 'item_copper_enr_heng', field: 'E', tiers: [40, 80] });
});

test('scenario B with the scraped database: 32 machines', async () => {
  const pick = (pred: (r: Recipe) => boolean) => find(pred)!.id;
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' }];
  p.envUnits = { acrid: 1 };
  // Fixture rechnet die Liquid-Xiranite-Aktivierung nicht in die Kette: hier als Input deklariert.
  p.inputs = [{ item: 'item_liquid_xiranite', mode: 'le' }];
  p.recipeChoice = {
    item_copper_enr2: pick((r) => r.building === 'item_port_phase_trans_2' && has(r.outputs, 'item_copper_enr2')),
    item_gas_copper_enr2: pick((r) => r.building === 'item_port_gas_reactor_1' && has(r.outputs, 'item_gas_copper_enr2')),
    item_gas_copper_enr: pick((r) => r.building === 'item_port_phase_trans_2' && has(r.outputs, 'item_gas_copper_enr')),
    item_copper_enr: pick((r) => r.building === 'item_port_magic_balancer_1' && has(r.outputs, 'item_copper_enr')),
    item_copper_nugget: pick((r) => r.building === 'item_port_furnance_1' && has(r.inputs, 'item_copper_ore')),
    item_gas_acid: pick((r) => r.building === 'item_port_phase_trans_1' && has(r.inputs, 'item_liquid_acid')),
  };
  p.forgeFields = [
    { id: 'L', from: 'item_copper_nugget', to: 'item_copper_ming', field: 'L', forgesPerField: 3, itemsInField: 25 },
    { id: 'T', from: 'item_copper_nugget', to: 'item_copper_hui', field: 'T', forgesPerField: 3, itemsInField: 25 },
  ];
  const r = await solvePlan(db, p);
  expect(r.machinesTotalBuild).toBe(32);
  expect(r.rawTotal.item_copper_ore).toBeCloseTo(360, 6);
  expect(r.rawTotal.item_liquid_acid).toBeCloseTo(6, 6);
  // Xiragen: 90 Rezept + 108 Aktivierung (Fluid-Gas-Wandler: Liquid Xiranite statt Xiragen)
  expect(r.side.item_gas_xiranite).toBeCloseTo(108, 6);
  expect(r.side.item_liquid_xiranite).toBeCloseTo(6, 6);
});

test('default recipes avoid container-unpacking loops', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' }];
  const r = await solvePlan(db, p);
  expect(Object.keys(r.shortage)).toEqual([]);
  expect(Object.keys(r.machines).some((id) => r.recipes[id].building === 'item_port_dismantler_1')).toBe(false);
});

test('items only producible in another region are flagged', async () => {
  const p = basePlan(db.defaultBoundary);
  p.region = 'valley4';
  p.targets = [{ item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' }];
  const r = await solvePlan(db, p);
  expect(r.notes.some((n) => n.includes('Pyrrolite') && n.includes('Region'))).toBe(true);
});
