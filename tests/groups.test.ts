import { toggleGroup } from '../src/core/groups';

test('two ungrouped locations form a new group', () => {
  expect(toggleGroup([], 'a', 'b')).toEqual([['a', 'b']]);
});

test('location joins the group of the other one', () => {
  expect(toggleGroup([['a', 'c']], 'a', 'b')).toEqual([['a', 'c', 'b']]);
  expect(toggleGroup([['b', 'c']], 'a', 'b')).toEqual([['b', 'c', 'a']]);
});

test('two groups are merged', () => {
  expect(toggleGroup([['a', 'c'], ['b', 'd']], 'a', 'b')).toEqual([['a', 'c', 'b', 'd']]);
});

test('toggling a grouped location removes it; groups of one dissolve', () => {
  expect(toggleGroup([['a', 'b', 'c']], 'a', 'b')).toEqual([['a', 'c']]);
  expect(toggleGroup([['a', 'b']], 'a', 'b')).toEqual([]);
});
