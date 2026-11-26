import { getHighs } from '../src/core/highs';

test('highs loads and solves max x s.t. x <= 3', async () => {
  const highs = await getHighs();
  const res = highs.solve('Maximize\n obj: x\nSubject To\n c1: x <= 3\nEnd\n');
  expect(res.Status).toBe('Optimal');
  expect((res.Columns.x as { Primal: number }).Primal).toBeCloseTo(3);
});
