import { decodePlan, encodePlan } from '../src/state/planCodec';
import { basePlan } from '../src/core/plan';

test('plan survives encode/decode', () => {
  const p = basePlan(['item_copper_ore']);
  p.targets = [{ item: 'item_copper_enr2_cmpt', rate: 18, mode: 'eq' }];
  p.forgeFields = [{ id: 'L', from: 'a', to: 'b', field: 'L', forgesPerField: 3, itemsInField: 25, fixedFields: 2 }];
  const s = encodePlan(p);
  expect(s).toMatch(/^[A-Za-z0-9+\-$]*$/);
  expect(decodePlan(s)).toEqual(p);
});

test('garbage decodes to null', () => {
  expect(decodePlan('not-a-plan')).toBeNull();
  expect(decodePlan('')).toBeNull();
});

test('missing fields are filled with defaults', () => {
  const s = encodePlan({ targets: [{ item: 'x', mode: 'eq' }] } as never);
  const p = decodePlan(s)!;
  expect(p.targets).toHaveLength(1);
  expect(p.forgeFields).toEqual([]);
  expect(p.region).toBe('wuling');
});
