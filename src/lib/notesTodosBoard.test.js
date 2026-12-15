import test from 'node:test';
import assert from 'node:assert/strict';
import { moveItemToStatus } from './notesTodosBoard.js';

test('moves one item and returns its previous value without changing other items', () => {
  const first = { id: 'one', status: 'todo', title: 'First' };
  const second = { id: 'two', status: 'todo', title: 'Second' };
  const items = [first, second];

  const result = moveItemToStatus(items, 'one', 'doing');

  assert.deepEqual(result, {
    items: [{ ...first, status: 'doing' }, second],
    previousItem: first,
    moved: true,
  });
  assert.equal(result.items[0] === first, false);
  assert.equal(result.items[1], second);
  assert.equal(items[0].status, 'todo');
});
