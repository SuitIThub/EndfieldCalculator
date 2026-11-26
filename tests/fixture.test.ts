import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';

const fx = loadFixture(fixtureJson);

test('loads both scenarios as plans', () => {
  expect(Object.keys(fx.plans).sort()).toEqual(['A_separatorkern', 'B_schmieden']);
  expect(fx.plans.B_schmieden.recipeChoice.hetonite).toBe('equilibrium_hetonite');
  expect(fx.plans.B_schmieden.targets).toEqual([{ item: 'pyrrolite_part', rate: 18, mode: 'eq' }]);
  expect(fx.plans.A_separatorkern.envUnits).toEqual({ stable: 1, acrid: 1 });
});

test('maps recipe fields', () => {
  expect(fx.db.recipes.l_field_s3.side).toEqual([{ item: 'xiragen', count: 18 }]);
  expect(fx.db.recipes.l_field_s3.seconds).toBe(10);
  expect(fx.db.recipes.pyrrolite_gas.env).toBe('acrid');
  expect(fx.db.recipes.acridgen_from_acid.sideNote).toMatch(/Liquid-Xiranite/);
  expect(fx.db.recipesByOutput.hetonite_gas.sort()).toEqual(['hetonite_gas_purify', 'hetonite_to_gas']);
});

test('environments and boundary', () => {
  expect(fx.db.envs.acrid).toMatchObject({ gas: 'acridgen', perUnitPerMin: 6 });
  expect(fx.db.defaultBoundary).toEqual(['cuprium_ore', 'clean_water', 'inergen', 'xiragen', 'buckflower']);
  expect(fx.db.items.acridgen.phase).toBe('gas');
  expect(fx.db.items.clean_water.phase).toBe('liquid');
  expect(fx.db.items.cuprium.phase).toBe('solid');
});
