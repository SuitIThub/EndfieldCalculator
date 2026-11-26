import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { solvePlan } from '../src/core/solve';
import type { Plan, Result } from '../src/core/types';

const fx = loadFixture(fixtureJson);
const clone = (p: Plan): Plan => structuredClone(p);
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

function expectCloseMap(actual: Record<string, number>, expected: Record<string, number>) {
  const keys = Object.keys(actual).filter((k) => Math.abs(actual[k]) > 1e-6);
  expect(keys.sort()).toEqual(Object.keys(expected).sort());
  for (const [k, v] of Object.entries(expected)) expect(actual[k]).toBeCloseTo(v, 6);
}

function checkScenario(name: string, r: Result) {
  const exp = fx.expected[name];
  expect(r.status).toBe('ok');
  expect(Object.keys(r.machines).sort()).toEqual(Object.keys(exp.machines).sort());
  for (const [id, m] of Object.entries<any>(exp.machines)) {
    expect(r.machines[id].exact).toBeCloseTo(m.exact, 6);
    expect(r.machines[id].build).toBe(m.build);
    expect(r.machines[id].utilizationLast).toBeCloseTo(m.utilization_last, 6);
  }
  expectCloseMap(r.raw, exp.raw_ingredients_per_min);
  expectCloseMap(r.side, exp.side_consumption_per_min);
  expectCloseMap(r.surplus, exp.byproducts_per_min);
  expectCloseMap(r.rawTotal, exp.raw_total_per_min);
  const envGasFromRaw = Object.fromEntries(Object.entries(r.envGas).filter(([g]) => r.boundary.includes(g)));
  expectCloseMap(envGasFromRaw, exp.env_gas_from_raw_per_min);
  expect(Object.keys(r.envs).sort()).toEqual(Object.keys(exp.environments).sort());
  for (const [e, ev] of Object.entries<any>(exp.environments)) {
    expect(r.envs[e].units).toBe(ev.dispersing_units);
    expect(r.envs[e].gas).toBe(ev.gas);
    expect(r.envs[e].gasPerMin).toBeCloseTo(ev.gas_per_min, 6);
    expect([...r.envs[e].recipes].sort()).toEqual([...ev.facilities_inside].sort());
  }
  expect(r.machinesTotalBuild).toBe(exp.machines_total_build);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
}

test('scenario A matches fixture', async () => {
  checkScenario('A_separatorkern', await solvePlan(fx.db, fx.plans.A_separatorkern));
});

test('scenario B matches fixture', async () => {
  checkScenario('B_schmieden', await solvePlan(fx.db, fx.plans.B_schmieden));
});

test('infeasible input yields shortage instead of error', async () => {
  const p = clone(fx.plans.B_schmieden);
  p.inputs = [{ item: 'cuprium_ore', rate: 100, mode: 'le' }];
  const r = await solvePlan(fx.db, p);
  expect(r.status).toBe('ok');
  expect(sum(r.shortage)).toBeGreaterThan(0);
  expect(r.rawTotal.cuprium_ore).toBeLessThanOrEqual(100 + 1e-6);
});

test('inputs only maximizes target', async () => {
  const p = clone(fx.plans.B_schmieden);
  p.targets = [{ item: 'pyrrolite_part', mode: 'eq' }];
  p.inputs = [{ item: 'cuprium_ore', rate: 360, mode: 'le' }];
  const r = await solvePlan(fx.db, p);
  expect(r.outputs.pyrrolite_part).toBeCloseTo(18, 6);
  expect(sum(r.shortage)).toBeCloseTo(0, 6);
});

test('target without amount and without bounded input defaults to 30/min', async () => {
  const p = clone(fx.plans.B_schmieden);
  p.targets = [{ item: 'pyrrolite_part', mode: 'eq' }];
  const r = await solvePlan(fx.db, p);
  expect(r.outputs.pyrrolite_part).toBeCloseTo(30, 6);
});

test('declared intermediate stops expansion', async () => {
  const p = clone(fx.plans.A_separatorkern);
  p.inputs = [{ item: 'separator_core', mode: 'le' }];
  const r = await solvePlan(fx.db, p);
  expect(r.machines.separator_core).toBeUndefined();
  expect(r.machines.cuprium_canister).toBeUndefined();
  expect(r.machines.xiranite_sky).toBeUndefined();
  expect(r.rawTotal.separator_core).toBeCloseTo(90, 6);
});

test('item without recipe becomes raw input', async () => {
  const r = await solvePlan(fx.db, fx.plans.B_schmieden);
  expect(r.boundary).toContain('precipitation_acid');
  expect(r.rawTotal.precipitation_acid).toBeCloseTo(6, 6);
});

test('target that is a boundary item is imported directly', async () => {
  const p = clone(fx.plans.B_schmieden);
  p.targets = [{ item: 'cuprium_ore', rate: 30, mode: 'eq' }];
  const r = await solvePlan(fx.db, p);
  expect(r.rawTotal.cuprium_ore).toBeCloseTo(30, 6);
  expect(r.machinesTotalBuild).toBe(0);
});

test('fixed machine count below demand shows shortage', async () => {
  const p = clone(fx.plans.B_schmieden);
  p.fixedMachines = { l_field_s3: 1 };
  const r = await solvePlan(fx.db, p);
  expect(r.machines.l_field_s3.build).toBe(1);
  expect(sum(r.shortage)).toBeGreaterThan(0);
});

test('near-integer machine counts are not rounded up', async () => {
  const p = clone(fx.plans.B_schmieden);
  p.targets = [{ item: 'pyrrolite_part', rate: 18.0000000001, mode: 'eq' }];
  const r = await solvePlan(fx.db, p);
  expect(r.machines.refine_cuprium.build).toBe(12);
  expect(r.machines.pyrrolite_from_gas.build).toBe(3);
});
