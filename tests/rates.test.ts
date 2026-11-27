import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { basePlan } from '../src/core/plan';
import { toPerMin } from '../src/core/rates';

const fx = loadFixture(fixtureJson);
const db = loadDb();

test('unit conversion to items per minute', () => {
  const r = fx.db.recipes.pyrrolite_part;
  expect(toPerMin(fx.db, 2, 'min', 'pyrrolite_part')).toBe(2);
  expect(toPerMin(fx.db, 0.5, 's', 'pyrrolite_part')).toBe(30);
  expect(toPerMin(fx.db, 2, 'lane', 'pyrrolite_part')).toBe(60);
  expect(toPerMin(fx.db, 1, 'lane', 'clean_water')).toBe(120);
  expect(toPerMin(fx.db, 3, 'machine', 'pyrrolite_part', r)).toBeCloseTo(18, 6);
  expect(toPerMin(fx.db, 3, 'machine', 'pyrrolite_part')).toBeUndefined();
});

test('target given as machine output uses the recipe at the target', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  p.targets = [{ item: 'pyrrolite_part', rate: 3, unit: 'machine', mode: 'eq' }];
  const r = await solvePlan(fx.db, p);
  expect(r.outputs.pyrrolite_part).toBeCloseTo(18, 6);
  expect(r.resolvedRates['T:pyrrolite_part']).toMatchObject({ recipe: 'pyrrolite_part' });
  expect(r.resolvedRates['T:pyrrolite_part'].perMin).toBeCloseTo(18, 6);
});

test('target in items per second and in belts', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  p.targets = [{ item: 'pyrrolite_part', rate: 0.3, unit: 's', mode: 'eq' }];
  expect((await solvePlan(fx.db, p)).outputs.pyrrolite_part).toBeCloseTo(18, 6);
  p.targets = [{ item: 'pyrrolite_part', rate: 0.6, unit: 'lane', mode: 'eq' }];
  expect((await solvePlan(fx.db, p)).outputs.pyrrolite_part).toBeCloseTo(18, 6);
});

test('input given as machine output of its default producer (mining rigs)', async () => {
  const p = basePlan();
  p.targets = [{ item: 'item_copper_nugget', mode: 'eq' }];
  p.inputs = [{ item: 'item_copper_ore', rate: 3, unit: 'machine', mode: 'le' }];
  const r = await solvePlan(db, p);
  // 3 Hydro-Bohrer, niedrige Reinheit 10/min → 30 Erz/min
  expect(r.resolvedRates['I:item_copper_ore'].perMin).toBeCloseTo(30, 6);
  expect(r.rawTotal.item_copper_ore).toBeCloseTo(30, 6);
});
