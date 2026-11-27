import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { solvePlan } from '../src/core/solve';
import { forgeFieldRecipe, forgeProbability, overflowLossFraction } from '../src/core/forge';

const fx = loadFixture(fixtureJson);

test('forge probabilities', () => {
  expect(forgeProbability('L', 1).p).toBe(0.2);
  expect(forgeProbability('T', 3).p).toBe(0.6);
  expect(forgeProbability('L', 4).p).toBe(1);
  expect(forgeProbability('E', 2)).toMatchObject({ p: 0.4 });
  expect(forgeProbability('E', 4).p).toBe(0.8);
  expect(forgeProbability('E', 2).assumption).toBeTruthy();
  expect(() => forgeProbability('L', 5)).toThrow();
});

test('S3 L field equals fixture field recipe', () => {
  const r = forgeFieldRecipe({ id: 'l', from: 'cuprium', to: 'l_cuprium', field: 'L', forgesPerField: 3, itemsInField: 25 });
  const f = fx.db.recipes.l_field_s3;
  expect(r.seconds).toBe(f.seconds);
  expect(r.inputs).toEqual(f.inputs);
  expect(r.outputs).toEqual(f.outputs);
  expect(r.side).toEqual(f.side);
  expect(r.kind).toBe('forge-field');
  expect(r.assumption).toMatch(/return loop/);
});

test('overflow loss fraction', () => {
  expect(overflowLossFraction(2, 3)).toBeCloseTo(0.125, 9);
});

test('scenario B with configured forge fields matches fixture totals', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  delete p.recipeChoice.l_cuprium;
  delete p.recipeChoice.t_cuprium;
  p.forgeFields = [
    { id: 'L', from: 'cuprium', to: 'l_cuprium', field: 'L', forgesPerField: 3, itemsInField: 25 },
    { id: 'T', from: 'cuprium', to: 't_cuprium', field: 'T', forgesPerField: 3, itemsInField: 25 },
  ];
  const db = structuredClone(fx.db);
  delete db.recipes.l_field_s3;
  delete db.recipes.t_field_s3;
  const r = await solvePlan(db, p);
  expect(r.machines['forge:L'].build).toBe(2);
  expect(r.machinesTotalBuild).toBe(32);
  expect(r.side.xiragen).toBeCloseTo(108, 6);
  expect(r.rawTotal.cuprium_ore).toBeCloseTo(360, 6);
});

test('fixed forge field count shows shortage', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  p.forgeFields = [{ id: 'L', from: 'cuprium', to: 'l_cuprium', field: 'L', forgesPerField: 3, itemsInField: 25, fixedFields: 1 }];
  const r = await solvePlan(fx.db, p);
  expect(r.machines['forge:L'].build).toBe(1);
  expect(r.shortage.l_cuprium ?? 0).toBeGreaterThan(0);
});

test('forge field recipe carries its field configuration for display', () => {
  const r = forgeFieldRecipe({ id: 'x', from: 'a', to: 'b', field: 'T', forgesPerField: 3, itemsInField: 20 });
  expect(r.forgeField).toEqual({ field: 'T', forges: 3, items: 20, p: 0.6 });
});
