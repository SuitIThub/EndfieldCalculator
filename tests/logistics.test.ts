import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { solvePlan } from '../src/core/solve';
import { controllerSettings, groupLogistics, laneCapacity, mergersFor, splittersFor } from '../src/core/logistics';

const fx = loadFixture(fixtureJson);

test('lane capacity per phase', () => {
  expect(laneCapacity('solid')).toBe(30);
  expect(laneCapacity('liquid')).toBe(120);
  expect(laneCapacity('gas')).toBe(120);
});

test('splitters for 1->3 trees', () => {
  expect(splittersFor(1, 1)).toBe(0);
  expect(splittersFor(3, 1)).toBe(1);
  expect(splittersFor(7, 1)).toBe(3);
  expect(splittersFor(4, 2)).toBe(2);
  expect(splittersFor(2, 4)).toBe(0);
});

test('mergers for 4->1 trees', () => {
  expect(mergersFor(4, 1)).toBe(1);
  expect(mergersFor(5, 1)).toBe(2);
  expect(mergersFor(1, 1)).toBe(0);
});

test('controller settings in steps of 6, max 30 each', () => {
  expect(controllerSettings(18)).toEqual({ settings: [18], deviation: 0 });
  expect(controllerSettings(45)).toEqual({ settings: [30, 18], deviation: 3 });
  expect(controllerSettings(0)).toEqual({ settings: [], deviation: 0 });
  expect(controllerSettings(4)).toEqual({ settings: [6], deviation: 2 });
});

test('scenario B refining lanes', async () => {
  const r = await solvePlan(fx.db, fx.plans.B_schmieden);
  const g = groupLogistics(fx.db, r).find((x) => x.recipe === 'refine_cuprium')!;
  expect(g.machines).toBe(12);
  const ore = g.lanes.find((l) => l.item === 'cuprium_ore')!;
  expect(ore).toMatchObject({ dir: 'in', phase: 'solid', lanes: 12, splitters: 0 });
  expect(ore.rate).toBeCloseTo(360, 6);
  expect(ore.utilization).toBeCloseTo(1, 6);
  const water = g.lanes.find((l) => l.item === 'clean_water')!;
  expect(water).toMatchObject({ phase: 'liquid', lanes: 3 });
  const cu = g.lanes.find((l) => l.item === 'cuprium')!;
  expect(cu).toMatchObject({ dir: 'out', lanes: 12, mergers: 0 });
});

test('controller hint when an item feeds machines and an unlimited sink', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  p.targets.push({ item: 'cuprium', rate: 30, mode: 'eq' });
  const r = await solvePlan(fx.db, p);
  const hints = groupLogistics(fx.db, r).flatMap((g) => g.controllers);
  expect(hints).toEqual([{ item: 'cuprium', target: 30, settings: [30], deviation: 0 }]);
});
