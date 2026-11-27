import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { buildTree, type TreeNode } from '../src/core/tree';
import { groupLogistics } from '../src/core/logistics';
import { forgeFieldRecipe } from '../src/core/forge';
import { basePlan } from '../src/core/plan';
import type { GameDb } from '../src/core/types';

const fx = loadFixture(fixtureJson);
const db = loadDb();
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
function all(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((n) => [n, ...all(n.children)]);
}

test('pure A<->B cycle cannot produce anything: shortage shows at B', async () => {
  const d: GameDb = {
    items: {}, buildings: {}, envs: {}, defaultBoundary: [], recipesByOutput: {},
    recipes: {
      rA: { id: 'rA', building: 'm', seconds: 2, inputs: [{ item: 'B', count: 1 }], outputs: [{ item: 'A', count: 1 }] },
      rB: { id: 'rB', building: 'm', seconds: 2, inputs: [{ item: 'A', count: 1 }], outputs: [{ item: 'B', count: 1 }] },
    },
  };
  const p = basePlan();
  p.targets = [{ item: 'A', rate: 30, mode: 'eq' }];
  const r = await solvePlan(d, p);
  const nodes = all(buildTree(r, ['A']));
  expect(nodes[0].recipe).toBe('rA');
  expect(nodes.find((n) => n.item === 'B')?.kind).toBe('missing');
  expect(r.shortage.A ?? 0).toBeCloseTo(0, 6);
});

test('default recipes never form closed loops on real Wuling items', async () => {
  for (const item of ['item_gas_copper_enr2', 'item_copper_bright_cmpt', 'item_copper_bright']) {
    const p = basePlan(db.defaultBoundary);
    p.targets = [{ item, rate: 10, mode: 'eq' }];
    const r = await solvePlan(db, p);
    expect([item, sum(r.shortage)]).toEqual([item, 0]);
  }
});

test('activation and environment chains appear as extra tree roots', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' }];
  const r = await solvePlan(db, p);
  const roots = buildTree(r, ['item_copper_enr2_cmpt']);
  const act = roots.find((n) => n.item === 'item_liquid_xiranite');
  const env = roots.find((n) => n.item === 'item_gas_acid');
  expect(act?.label).toBe('Aktivierung');
  expect(act?.kind).toBe('produced');
  expect(env?.label).toBe('Umgebung');
  expect(env?.rate).toBeCloseTo(6, 6);
});

test('forge field with p < 100 % reports throughput and return flow', async () => {
  const rec = forgeFieldRecipe({ id: 'L', from: 'cuprium', to: 'l_cuprium', field: 'L', forgesPerField: 3, itemsInField: 25 });
  expect(rec.forge).toEqual({ throughputPerMin: 150, convertedPerMin: 90, returnPerMin: 60 });
  const p = structuredClone(fx.plans.B_schmieden);
  p.forgeFields = [{ id: 'L', from: 'cuprium', to: 'l_cuprium', field: 'L', forgesPerField: 3, itemsInField: 25 }];
  const r = await solvePlan(fx.db, p);
  const g = groupLogistics(fx.db, r).find((x) => x.recipe === 'forge:L')!;
  const ret = g.lanes.find((l) => l.dir === 'return')!;
  expect(ret.rate).toBeCloseTo(120, 6);
  expect(ret.lanes).toBe(4);
});

test('fixed machine count bounds an open target', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  p.targets = [{ item: 'pyrrolite_part', mode: 'eq' }];
  p.fixedMachines = { refine_cuprium: 12 };
  const r = await solvePlan(fx.db, p);
  expect(r.outputs.pyrrolite_part).toBeCloseTo(18, 6);
});
