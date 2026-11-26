import { extractDetail, extractItemSlugs, recipeKey } from '../scripts/scrape-lib';

const detail = { id: 'item_x', slug: 'x', category: 'products', nameI18nId: '1', craftedBy: [{ kind: 'machine', building: 'b', seconds: 2, inputs: [{ id: 'a', count: 1 }], outputs: [{ id: 'item_x', count: 1 }] }], en: { '1': 'Thing "quoted"' } };
const payload = `18:[["$","$L22",null,{"detail":${JSON.stringify(detail)}}]]`;
const half = Math.floor(payload.length / 2);
const html =
  `<html><script>self.__next_f.push([1,${JSON.stringify(payload.slice(0, half))}])</script>` +
  `<script>self.__next_f.push([1,${JSON.stringify(payload.slice(half))}])</script></html>`;

test('extracts the detail object across payload chunks', () => {
  const d = extractDetail(html)!;
  expect(d.id).toBe('item_x');
  expect(d.en['1']).toBe('Thing "quoted"');
  expect(d.craftedBy[0].building).toBe('b');
});

test('returns null when no detail present', () => {
  expect(extractDetail('<html></html>')).toBeNull();
});

test('extracts item slugs from list page', () => {
  const list = '<a href="/items/"></a><a href="/items/foo-bar/"></a><a href="/items/baz/"></a><a href="/items/foo-bar/"></a>';
  expect(extractItemSlugs(list)).toEqual(['baz', 'foo-bar']);
});

test('recipe key is order independent', () => {
  const a = { building: 'b', seconds: 2, inputs: [{ id: 'x', count: 1 }, { id: 'y', count: 2 }], outputs: [{ id: 'z', count: 1 }] };
  const b = { ...a, inputs: [...a.inputs].reverse() };
  expect(recipeKey(a)).toBe(recipeKey(b));
});
