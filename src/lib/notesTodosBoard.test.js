import test from 'node:test';
import assert from 'node:assert/strict';
import { moveItemToStatus, persistOptimisticMove } from './notesTodosBoard.js';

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

test('rolls an optimistic move back when persistence rejects', async () => {
  const item = { id: 'one', status: 'todo', title: 'First' };
  let optimisticItems;

  const result = await persistOptimisticMove([item], 'one', 'doing', async () => {
    assert.deepEqual(optimisticItems, [{ ...item, status: 'doing' }]);
    throw new Error('save failed');
  }, (nextItems) => { optimisticItems = nextItems; });

  assert.deepEqual(optimisticItems, [{ ...item, status: 'doing' }]);
  assert.deepEqual(result.items, [item]);
  assert.equal(result.previousItem, item);
  assert.equal(result.moved, true);
  assert.equal(result.persisted, false);
  assert.equal(result.error.message, 'save failed');
});

test('failed move rollback preserves another item moved while persistence is pending', async () => {
  const first = { id: 'one', status: 'todo' };
  const second = { id: 'two', status: 'todo' };
  let current = [first, second];
  let rejectSave;
  const pending = persistOptimisticMove(current, 'one', 'doing', () => new Promise((_, reject) => { rejectSave = reject; }),
    (next) => { current = next; },
    (itemId, previousItem) => { current = current.map((item) => item.id === itemId ? previousItem : item); });

  current = current.map((item) => item.id === 'two' ? { ...item, status: 'doing' } : item);
  rejectSave(new Error('save failed'));
  await pending;

  assert.deepEqual(current, [first, { ...second, status: 'doing' }]);
});

test('keeps the moved status when persistence returns an item without top-level status', async () => {
  const item = { id: 'one', status: 'todo', values: { __status: 'todo' } };

  const result = await persistOptimisticMove(
    [item],
    'one',
    'doing',
    async () => ({ id: item.id, values: { __status: 'doing' } }),
    () => {},
  );

  assert.equal(result.persisted, true);
  assert.equal(result.items[0].status, 'doing');
  assert.deepEqual(result.items[0].values, { __status: 'doing' });
});
