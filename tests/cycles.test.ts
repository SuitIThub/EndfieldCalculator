import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { buildTree, type TreeNode } from '../src/core/tree';
import { basePlan } from '../src/core/plan';

const db = loadDb();
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const all = (ns: TreeNode[]): TreeNode[] => ns.flatMap((n) => [n, ...all(n.children)]);

test('plants are not raw by default', () => {
  expect(db.defaultBoundary).not.toContain('item_plant_moss_1');
  expect(db.defaultBoundary).not.toContain('item_plant_moss_seed_1');
});

test('seed/plant loop feeds carbon production without imports', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_carbon_mtl', rate: 30, mode: 'eq' }];
  p.recipeChoice = { item_carbon_mtl: 'furnance_1:carbon_mtl' }; // Buckflower → Carbon
  const r = await solvePlan(db, p);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
  expect(r.rawTotal.item_plant_moss_1 ?? 0).toBeCloseTo(0, 6);
  // P Pflanzen = S Samen; 30 Pflanzen für Carbon + k zum Pflücken, 2k Samen = P → k = 30, P = 60
  expect(r.machines['planter_1:plant_moss_1'].exact).toBeCloseTo(2, 6);
  expect(r.machines['seedcol_1:plant_moss_seed_1'].exact).toBeCloseTo(1, 6);
  expect(all(buildTree(r, ['item_carbon_mtl'])).some((n) => n.kind === 'cycle')).toBe(true);
});

test('acid by-product of purification offsets acid import', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_liquid_copper_enr', rate: 30, mode: 'eq' }];
  p.recipeChoice = { item_liquid_copper_enr: 'liquid_purifier_1:liquid_copper_enr+liquid_acid', item_liquid_copper: 'mix_pool_1:liquid_copper' };
  const r = await solvePlan(db, p);
  const consumed = Object.values(r.flows).reduce((a, f) => a + Math.max(0, -(f.item_liquid_acid ?? 0)), 0);
  expect(consumed).toBeCloseTo(120, 6);
  expect(r.extracted.item_liquid_acid).toBeCloseTo(90, 6);
  expect(r.surplus.item_liquid_acid ?? 0).toBeCloseTo(0, 6);
});

test('unpinned items let the solver pick among all recipes', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_gas_copper_enr2', rate: 30, mode: 'eq' }];
  const r = await solvePlan(db, p);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
  expect(r.machines['gas_reactor_1:gas_copper_enr2'].exact).toBeGreaterThan(0);
});

test('environment only charged when an env recipe actually runs', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_gas_copper_enr', rate: 30, mode: 'eq' }];
  p.recipeChoice = { item_gas_copper_enr: 'phase_trans_2:gas_copper_enr' };
  const r = await solvePlan(db, p);
  expect(Object.keys(r.envs)).toEqual([]);
});

test('large unpinned plan solves quickly', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [
    { item: 'item_copper_bright_cmpt', rate: 10, mode: 'eq' },
    { item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' },
    { item: 'item_carbon_mtl', rate: 30, mode: 'eq' },
  ];
  const t0 = performance.now();
  const r = await solvePlan(db, p);
  expect(performance.now() - t0).toBeLessThan(2000);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
});

test('solver prefers a productive loop over a costlier non-loop route', async () => {
  const d = structuredClone(db);
  d.recipes = {
    farm: { id: 'farm', building: 'p', seconds: 2, inputs: [{ item: 'S', count: 1 }], outputs: [{ item: 'P', count: 1 }] },
    pick: { id: 'pick', building: 's', seconds: 2, inputs: [{ item: 'P', count: 1 }], outputs: [{ item: 'S', count: 2 }] },
    buy: { id: 'buy', building: 'x', seconds: 2, inputs: [{ item: 'ORE', count: 5 }], outputs: [{ item: 'P', count: 1 }] },
  };
  d.buildings = {};
  const p = basePlan([]);
  p.targets = [{ item: 'P', rate: 30, mode: 'eq' }];
  const r = await solvePlan(d, p);
  expect(r.machines.buy).toBeUndefined();
  expect(r.machines.farm.exact).toBeCloseTo(2, 6);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
});
