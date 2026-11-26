import { crucibleCombos } from '../src/core/crucible';
import { solvePlan } from '../src/core/solve';
import { basePlan } from '../src/core/plan';
import type { GameDb } from '../src/core/types';

function db(): GameDb {
  return {
    items: {},
    envs: {},
    defaultBoundary: [],
    recipesByOutput: {},
    buildings: {
      cru: { id: 'cru', name: 'Crucible', regions: [], crucible: 'basic' },
      adv: { id: 'adv', name: 'Advanced Crucible', regions: [], crucible: 'advanced' },
    },
    recipes: {
      a: { id: 'a', building: 'cru', seconds: 2, inputs: [{ item: 'X', count: 1 }], outputs: [{ item: 'Y', count: 1 }] },
      b: { id: 'b', building: 'cru', seconds: 2, inputs: [{ item: 'Y', count: 1 }], outputs: [{ item: 'Z', count: 1 }] },
      c: { id: 'c', building: 'cru', seconds: 2, inputs: [{ item: 'Q', count: 1 }], outputs: [{ item: 'R', count: 1 }] },
    },
  };
}

test('chained pair becomes one combo with internal transfer', () => {
  const d = db();
  const combos = crucibleCombos(d, [d.recipes.a, d.recipes.b]);
  expect(combos).toHaveLength(1);
  expect(combos[0]).toMatchObject({ building: 'adv', kind: 'crucible-combo', parts: ['a', 'b'], seconds: 60 });
  expect(combos[0].inputs).toEqual([{ item: 'X', count: 30 }]);
  expect(combos[0].outputs).toEqual([{ item: 'Z', count: 30 }]);
  expect(combos[0].assumption).toBeTruthy();
});

test('combo with two solid outputs is rejected', () => {
  const d = db();
  expect(crucibleCombos(d, [d.recipes.a, d.recipes.c])).toHaveLength(0);
});

test('solver uses the combo when advanced crucible is enabled', async () => {
  const p = basePlan();
  p.targets = [{ item: 'Z', rate: 30, mode: 'eq' }];
  p.useAdvancedCrucible = true;
  const r = await solvePlan(db(), p);
  expect(r.machinesTotalBuild).toBe(1);
  expect(Object.values(r.machines)[0].recipe).toBe('combo:a+b');
  const off = await solvePlan(db(), { ...p, useAdvancedCrucible: false });
  expect(off.machinesTotalBuild).toBe(2);
});
