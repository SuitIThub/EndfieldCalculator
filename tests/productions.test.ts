import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { buildTree, loopInputs, locationPath, type TreeNode } from '../src/core/tree';
import { lanesFor } from '../src/core/logistics';
import { basePlan } from '../src/core/plan';

const fx = loadFixture(fixtureJson);
const db = loadDb();
const all = (ns: TreeNode[]): TreeNode[] => ns.flatMap((n) => [n, ...all(n.children)]);
const GAS = 'item_gas_xiranite';

function xiragenPlan() {
  const p = basePlan();
  p.targets = [{ item: GAS, rate: 90, mode: 'eq' }];
  p.inputs = [{ item: 'item_xiranite_powder', mode: 'le' }];
  p.recipeChoice = { [GAS]: 'phase_trans_2:gas_xiranite' };
  return p;
}

test('activation chain is a separate production from the main chain', async () => {
  const r = await solvePlan(db, xiragenPlan());
  expect(r.locations[`T:${GAS}`]).toBe(`T:${GAS}`);
  expect(r.locations[`A:${GAS}`]).toBe(`A:${GAS}`);
  const main = r.productions[`T:${GAS}`];
  const act = r.productions[`A:${GAS}`];
  expect(main.purpose).toBe('main');
  expect(act.purpose).toBe('activation');
  // Hauptkette: 90/min → 3 Maschinen; die Aktivierung hat ihre eigenen Maschinen.
  expect(r.units[main.units[0]].build).toBe(3);
  expect(r.units[act.units[0]].build).toBeGreaterThan(0);
  expect(main.units[0]).not.toBe(act.units[0]);
  const tree = buildTree(r, [GAS], ['item_xiranite_powder']);
  const roots = tree.map((n) => [n.item, n.label ?? 'main']);
  expect(roots).toContainEqual([GAS, 'main']);
  expect(roots).toContainEqual([GAS, 'Activation']);
  // Am Hauptkettenknoten: genau 90/min Input → 3 Bänder, nicht die ganze Menge beider Ketten.
  const node = tree.find((n) => !n.label)!;
  const u = r.units[node.unit!];
  const lanes = lanesFor(db, r.recipes[u.recipe], u.flow, u.build, u.exact, node.fraction);
  expect(lanes.find((l) => l.dir === 'in')).toMatchObject({ lanes: 3 });
  expect(lanes.find((l) => l.dir === 'out')).toMatchObject({ lanes: 1 });
});

test('grouped locations share one production; tree shows both with the group marker', async () => {
  const p = xiragenPlan();
  p.groups = [[`T:${GAS}`, `A:${GAS}`]];
  const r = await solvePlan(db, p);
  expect(r.locations[`A:${GAS}`]).toBe(`T:${GAS}`);
  const prod = r.productions[`T:${GAS}`];
  expect(prod.locations.sort()).toEqual([`A:${GAS}`, `T:${GAS}`]);
  expect(prod.group).toBe(0);
  expect(prod.units).toHaveLength(1);
  const tree = buildTree(r, [GAS], ['item_xiranite_powder']);
  const main = tree.find((n) => !n.label)!;
  const act = tree.find((n) => n.label === 'Activation')!;
  expect(main.group).toBe(0);
  expect(act.group).toBe(0);
  expect(main.unit).toBe(act.unit);
  expect(main.rate).toBeCloseTo(90, 6);
  expect(main.rate + act.rate).toBeCloseTo(r.units[main.unit!].flow[GAS], 6);
});

test('an intermediate in two branches runs as two productions unless grouped', async () => {
  const sep = await solvePlan(fx.db, fx.plans.B_schmieden);
  const refine = Object.values(sep.units).filter((u) => u.recipe === 'refine_cuprium');
  expect(refine).toHaveLength(2);
  const locs = Object.keys(sep.locations).filter((l) => sep.productions[sep.locations[l]].item === 'cuprium');
  expect(locs).toHaveLength(2);
  const p = structuredClone(fx.plans.B_schmieden);
  p.groups = [locs];
  const r = await solvePlan(fx.db, p);
  const grouped = Object.values(r.units).filter((u) => u.recipe === 'refine_cuprium');
  expect(grouped).toHaveLength(1);
  expect(grouped[0].build).toBe(12);
  const marked = all(buildTree(r, ['pyrrolite_part'])).filter((n) => n.item === 'cuprium' && n.kind === 'produced');
  expect(marked).toHaveLength(2);
  expect(marked.every((n) => n.group === 0)).toBe(true);
});

test('recipe choice and fixed count apply per location', async () => {
  const sep = await solvePlan(fx.db, fx.plans.B_schmieden);
  const [l1, l2] = Object.keys(sep.locations).filter((l) => sep.productions[sep.locations[l]].item === 'cuprium');
  const p = structuredClone(fx.plans.B_schmieden);
  p.fixedMachines = { [`${l1}|refine_cuprium`]: 2 };
  const r = await solvePlan(fx.db, p);
  expect(r.units[`${l1}|refine_cuprium`].build).toBe(2);
  expect(r.units[`${l2}|refine_cuprium`].build).toBe(6);
  expect(r.productions[l1].shortage).toBeGreaterThan(0);
  expect(r.productions[l2].shortage).toBeCloseTo(0, 6);
});

test('location path is readable', () => {
  expect(locationPath('T:a>b>c', (s) => s.toUpperCase())).toBe('Target › A › B › C');
  expect(locationPath('A:x', (s) => s)).toBe('Activation › x');
});

test('loopInputs: inputs of a recipe that this chain makes further up', () => {
  const r = { id: 'r', building: 'b', seconds: 1, inputs: [{ item: 'gas', count: 2 }, { item: 'water', count: 1 }], outputs: [{ item: 'het', count: 1 }] } as never;
  expect(loopInputs('T:part>pyr>gas>het', r)).toEqual(['gas']);
  expect(loopInputs('T:part>pyr>het', r)).toEqual([]);
  expect(loopInputs('A:gas>het', r)).toEqual(['gas']);
});
