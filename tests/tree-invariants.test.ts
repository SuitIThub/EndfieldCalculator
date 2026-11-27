import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { buildTree, type TreeNode } from '../src/core/tree';
import { basePlan } from '../src/core/plan';
import type { Plan, Result } from '../src/core/types';

const fx = loadFixture(fixtureJson);
const db = loadDb();
const all = (ns: TreeNode[]): TreeNode[] => ns.flatMap((n) => [n, ...all(n.children)]);

/** Jede laufende Maschinengruppe muss im Baum vollständig auftauchen. */
function expectAllMachinesVisible(r: Result, plan: Plan) {
  const nodes = all(buildTree(r, plan.targets.map((t) => t.item), plan.inputs.map((i) => i.item)));
  for (const u of Object.values(r.units)) {
    const shown = nodes.filter((n) => n.unit === u.key).reduce((a, n) => a + (n.machines ?? 0), 0);
    expect([u.key, shown]).toEqual([u.key, expect.closeTo(u.exact, 6)]);
  }
}

test('lucidolite energy brick: the gas reactor is shown where it runs', async () => {
  const p = basePlan();
  p.targets = [{ item: 'item_copper_bright_cube', rate: 30, mode: 'eq' }];
  p.inputs = [{ item: 'item_copper_nugget', mode: 'le' }, { item: 'item_xiranite_powder', mode: 'le' }];
  const r = await solvePlan(db, p);
  expectAllMachinesVisible(r, p);
  // Der Reaktor stellt Clean Gas her (Hauptprodukt) – nicht als Nebenprodukt einer Turbid-Produktion.
  const reactor = Object.values(r.units).filter((u) => u.recipe === 'gas_reactor_1:gas_copper_bright_clear');
  expect(reactor.length).toBeGreaterThan(0);
  for (const u of reactor) expect(r.productions[u.prod].item).toBe('item_gas_copper_bright_clear');
});

test('fixture scenarios show all machines', async () => {
  for (const name of ['A_separatorkern', 'B_schmieden']) expectAllMachinesVisible(await solvePlan(fx.db, fx.plans[name]), fx.plans[name]);
});

test('loops and by-product plans show all machines', async () => {
  const plans: Plan[] = [];
  const a = basePlan();
  a.targets = [{ item: 'item_carbon_mtl', rate: 30, mode: 'eq' }];
  a.recipeChoice = { item_carbon_mtl: 'furnance_1:carbon_mtl' };
  plans.push(a);
  const b = basePlan();
  b.targets = [{ item: 'item_liquid_copper_enr', rate: 30, mode: 'eq' }];
  b.recipeChoice = { item_liquid_copper_enr: 'liquid_purifier_1:liquid_copper_enr+liquid_acid', item_liquid_copper: 'mix_pool_1:liquid_copper' };
  plans.push(b);
  const c = basePlan();
  c.targets = [{ item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' }, { item: 'item_copper_bright_cmpt', rate: 10, mode: 'eq' }];
  plans.push(c);
  for (const p of plans) expectAllMachinesVisible(await solvePlan(db, p), p);
});

test('a need fully covered by a by-product shows no shortage node', async () => {
  const p = basePlan();
  p.targets = [{ item: 'item_copper_bright_cube', rate: 30, mode: 'eq' }];
  p.inputs = [{ item: 'item_copper_nugget', mode: 'le' }, { item: 'item_xiranite_powder', mode: 'le' }];
  const r = await solvePlan(db, p);
  expect(Object.keys(r.shortage)).toEqual([]);
  const nodes = all(buildTree(r, ['item_copper_bright_cube'], ['item_copper_nugget', 'item_xiranite_powder']));
  expect(nodes.filter((n) => n.kind === 'missing')).toEqual([]);
  expect(nodes.some((n) => n.item === 'item_gas_copper_bright_turbid' && n.kind === 'byproduct')).toBe(true);
});

test('by-products are processed when a recipe can use them (turbid → clean lucidolite gas)', async () => {
  const p = basePlan();
  p.targets = [{ item: 'item_copper_bright_cube', rate: 30, mode: 'eq' }];
  const r = await solvePlan(db, p);
  expect(r.surplus.item_gas_copper_bright_turbid ?? 0).toBeCloseTo(0, 6);
  const purifier = Object.values(r.units).filter((u) => u.recipe === 'liquid_purifier_1:gas_copper_bright_clear');
  expect(purifier.reduce((a, u) => a + u.exact, 0)).toBeGreaterThan(0);
  expectAllMachinesVisible(r, p);
});

describe('a chosen recipe that closes a loop without outside supply', () => {
  const PYR = 'T:item_copper_enr2_cmpt>item_copper_enr2';
  const cases: [string, Record<string, string>, string][] = [
    // Hetonite aus Hetonite Gas, das selbst aus Hetonite gemacht wird.
    ['hetonite from hetonite gas', { [`${PYR}>item_gas_copper_enr2>item_gas_copper_enr>item_copper_enr`]: 'phase_trans_2:copper_enr' }, 'item_copper_enr'],
    // Pyrrolite Gas aus Pyrrolite (Pyrrolite wird aus dem Gas gemacht).
    ['pyrrolite gas from pyrrolite', { [`${PYR}>item_gas_copper_enr2`]: 'phase_trans_2:gas_copper_enr2' }, 'item_gas_copper_enr2'],
  ];
  test.each(cases)('%s: the shortage sits at the chosen place, the chain above stays visible', async (_, choice, culprit) => {
    const p = basePlan();
    p.targets = [{ item: 'item_copper_enr2_cmpt', rate: 30, mode: 'eq' }];
    p.recipeChoice = choice;
    const r = await solvePlan(db, p);
    expect(Object.keys(r.shortage)).toEqual([culprit]);
    const nodes = all(buildTree(r, ['item_copper_enr2_cmpt'], []));
    const missing = nodes.filter((n) => n.kind === 'missing');
    expect(missing.map((n) => n.loc)).toEqual([Object.keys(choice)[0]]);
    expectAllMachinesVisible(r, p);
  });
});
