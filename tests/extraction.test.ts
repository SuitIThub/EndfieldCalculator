import { loadDb } from '../src/core/db';
import { solvePlan } from '../src/core/solve';
import { basePlan } from '../src/core/plan';

const db = loadDb();

test('no manual raw boundary by default', () => {
  expect(db.defaultBoundary).toEqual([]);
});

test('extraction recipes exist for pumped and mined resources', () => {
  const ex = Object.values(db.recipes).filter((r) => r.kind === 'extraction');
  const byItem = Object.fromEntries(ex.map((r) => [r.outputs[0].item, r]));
  expect(byItem.item_liquid_water.building).toBe('item_port_pump_1');
  expect(byItem.item_liquid_water.inputs).toEqual([]);
  expect((byItem.item_liquid_water.outputs[0].count * 60) / byItem.item_liquid_water.seconds).toBe(60);
  expect(byItem.item_liquid_acid.building).toBe('item_port_pump_2');
  expect(byItem.item_copper_ore.building).toBe('item_port_miner_4');
  expect(byItem.item_copper_ore.purity).toEqual({ low: 10, high: 20 });
  expect(byItem.item_copper_ore.side).toEqual([{ item: 'item_liquid_water', count: 6 }]);
  expect(byItem.item_gas_xiranite.building).toBe('item_port_gas_pump_1');
  expect(db.buildings.item_port_pump_1.name).toBe('Fluid Pump');
});

test('resources are extracted, not imported; extractors counted separately (low purity default)', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_copper_nugget', rate: 60, mode: 'eq' }];
  p.recipeChoice = { item_copper_nugget: 'furnance_1:copper_nugget+liquid_sewage' };
  const r = await solvePlan(db, p);
  expect(r.rawTotal).toEqual({});
  expect(r.extracted.item_copper_ore).toBeCloseTo(60, 6);
  // niedrige Reinheit: 10 Erz/min je Rig
  expect(r.machines['extract:item_copper_ore'].build).toBe(6);
  // 60 Wasser für die Refining Units + 6 Hydro Mining Rigs × 6/min
  expect(r.extracted.item_liquid_water).toBeCloseTo(96, 6);
  expect(r.machinesTotalBuild).toBe(2);
  expect(r.extractorsBuild).toBe(6 + 2);
});

test('high purity doubles the extraction rate', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_copper_ore', rate: 60, mode: 'eq' }];
  p.purity = { item_copper_ore: 'high' };
  const r = await solvePlan(db, p);
  expect(r.machines['extract:item_copper_ore'].build).toBe(3);
});

test('gas vents have purity, pumps do not', () => {
  const ex = (id: string) => db.recipes[`extract:${id}`];
  expect(ex('item_gas_xiranite').purity).toEqual({ low: 10, high: 20 });
  expect(ex('item_liquid_water').purity).toBeUndefined();
});

test('items without any recipe must be provided by the player', async () => {
  const p = basePlan(db.defaultBoundary);
  p.targets = [{ item: 'item_carbon_mtl', rate: 30, mode: 'eq' }];
  p.recipeChoice = { item_carbon_mtl: 'furnance_1:carbon_mtl#4' }; // Wood → Carbon
  const r = await solvePlan(db, p);
  expect(r.rawTotal.item_plant_tundra_wood).toBeCloseTo(30, 6);
  expect(r.boundary).toContain('item_plant_tundra_wood');
});
