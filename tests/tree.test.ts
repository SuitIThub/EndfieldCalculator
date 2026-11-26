import fixtureJson from './fixtures/pyrrolite-part.json';
import { loadFixture } from '../src/core/fixture';
import { solvePlan } from '../src/core/solve';
import { buildTree, type TreeNode } from '../src/core/tree';
import { basePlan } from '../src/core/plan';
import type { GameDb } from '../src/core/types';

const fx = loadFixture(fixtureJson);

function find(nodes: TreeNode[], item: string): TreeNode | undefined {
  for (const n of nodes) {
    if (n.item === item) return n;
    const c = find(n.children, item);
    if (c) return c;
  }
}

test('scenario B tree root and first level', async () => {
  const r = await solvePlan(fx.db, fx.plans.B_schmieden);
  const all = buildTree(r, ['pyrrolite_part']);
  // Zusatzwurzel: Acridgen-Kette für die Umgebung.
  expect(all.filter((n) => n.label === 'Umgebung').map((n) => n.item)).toEqual(['acridgen']);
  const tree = all.filter((n) => !n.label);
  expect(tree).toHaveLength(1);
  expect(tree[0]).toMatchObject({ item: 'pyrrolite_part', recipe: 'pyrrolite_part', kind: 'produced' });
  expect(tree[0].rate).toBeCloseTo(18, 6);
  expect(tree[0].machines).toBeCloseTo(3, 6);
  expect(tree[0].children[0].item).toBe('pyrrolite');
  expect(tree[0].children[0].rate).toBeCloseTo(90, 6);
  const ore = find(tree, 'cuprium_ore')!;
  expect(ore.kind).toBe('raw');
});

test('declared input is marked as input', async () => {
  const p = structuredClone(fx.plans.A_separatorkern);
  p.inputs = [{ item: 'separator_core', mode: 'le' }];
  const r = await solvePlan(fx.db, p);
  const tree = buildTree(r, ['pyrrolite_part'], ['separator_core']);
  expect(find(tree, 'separator_core')!.kind).toBe('input');
  expect(find(tree, 'separator_core')!.children).toHaveLength(0);
});

test('cyclic recipes produce a finite tree with a cycle marker', async () => {
  const db: GameDb = {
    items: {},
    buildings: {},
    envs: {},
    defaultBoundary: [],
    recipesByOutput: {},
    recipes: {
      rA: { id: 'rA', building: 'm', seconds: 2, inputs: [{ item: 'B', count: 1 }, { item: 'X', count: 1 }], outputs: [{ item: 'A', count: 2 }] },
      rB: { id: 'rB', building: 'm', seconds: 2, inputs: [{ item: 'A', count: 1 }], outputs: [{ item: 'B', count: 1 }] },
    },
  };
  const p = basePlan();
  p.targets = [{ item: 'A', rate: 30, mode: 'eq' }];
  const r = await solvePlan(db, p);
  const tree = buildTree(r, ['A']);
  const cyc = find(tree, 'A' as string);
  expect(cyc).toBeDefined();
  const b = find(tree, 'B')!;
  expect(b.children.find((c) => c.item === 'A')!.kind).toBe('cycle');
  expect(find(tree, 'X')!.kind).toBe('raw');
});

test('shortage share appears as missing node, producers are not over-allocated', async () => {
  const p = structuredClone(fx.plans.B_schmieden);
  p.fixedMachines = { l_field_s3: 1 };
  const r = await solvePlan(fx.db, p);
  const tree = buildTree(r, ['pyrrolite_part']);
  const eq = find(tree, 'hetonite')!;
  const lNodes = eq.children.filter((c) => c.item === 'l_cuprium');
  const produced = lNodes.find((n) => n.kind === 'produced')!;
  const missing = lNodes.find((n) => n.kind === 'missing')!;
  expect(produced.machines!).toBeLessThanOrEqual(1 + 1e-9);
  expect(produced.rate + missing.rate).toBeCloseTo(180, 6);
  expect(missing.rate).toBeCloseTo(r.shortage.l_cuprium, 6);
});
