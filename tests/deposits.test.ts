import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { basePlan } from '../src/core/plan';

const db = loadDb();
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

function plan(rate?: number) {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_iron_ore', rate, mode: 'eq' }];
  p.deposits = { item_iron_ore: { high: 1, low: 2 } };
  return p;
}

test('limited deposits are filled high purity first', async () => {
  const r = await solvePlan(db, plan(30));
  expect(r.machines['extract:item_iron_ore:high'].build).toBe(1);
  expect(r.machines['extract:item_iron_ore:low'].exact).toBeCloseTo(1, 6);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
  expect(r.extracted.item_iron_ore).toBeCloseTo(30, 6);
});

test('demand beyond the deposits shows a shortage at the resource', async () => {
  const r = await solvePlan(db, plan(50));
  expect(r.extracted.item_iron_ore).toBeCloseTo(40, 6);
  expect(r.shortage.item_iron_ore).toBeCloseTo(10, 6);
  expect(r.machines['extract:item_iron_ore:low'].build).toBe(2);
});

test('open target is maximized by the available deposits', async () => {
  const r = await solvePlan(db, plan(undefined));
  expect(r.outputs.item_iron_ore).toBeCloseTo(40, 6);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
});

test('gas vents can be limited too', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_gas_inert', rate: 25, mode: 'eq' }];
  p.deposits = { item_gas_inert: { high: 0, low: 3 } };
  const r = await solvePlan(db, p);
  expect(r.machines['extract:item_gas_inert:low'].build).toBe(3);
  expect(r.machines['extract:item_gas_inert:high']).toBeUndefined();
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
});
