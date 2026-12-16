import { reconcileItemValues } from './notesTodosTaxonomy.js';

export function scrollBoardWithKeyboard(event) {
  if (event.target !== event.currentTarget) return false;
  const board = event.currentTarget;
  const step = Math.max(230, Math.round(board.clientWidth * 0.75));
  if (event.key === 'ArrowRight') board.scrollLeft += step;
  else if (event.key === 'ArrowLeft') board.scrollLeft -= step;
  else if (event.key === 'Home') board.scrollLeft = 0;
  else if (event.key === 'End') board.scrollLeft = board.scrollWidth;
  else return false;
  event.preventDefault();
  return true;
}

export function reconcileItemsForBoard(items, type, taxonomy) {
  const activeNames = taxonomy.filter((entry) => entry.enabled).map((entry) => entry.name);
  return items.map((item) => {
    const values = {
      ...item.values,
      ...(type === 'notes' ? { __category: item.category ?? item.values?.__category } : {}),
      ...(type === 'todos' ? { __status: item.status ?? item.values?.__status } : {}),
    };
    const reconciledValues = reconcileItemValues(values, type, activeNames);
    return type === 'notes'
      ? { ...item, category: reconciledValues.__category, values: reconciledValues }
      : { ...item, status: reconciledValues.__status, done: reconciledValues.__done, values: reconciledValues };
  });
}

export function moveItemToStatus(items, itemId, nextStatus) {
  const previousItem = items.find((item) => item.id === itemId);

  if (!previousItem) return { items, previousItem, moved: false };

  return {
    items: items.map((item) =>
      item.id === itemId ? { ...item, status: nextStatus } : item
    ),
    previousItem,
    moved: true,
  };
}

export function moveItemToCategory(items, itemId, nextCategory) {
  const previousItem = items.find((item) => item.id === itemId);

  if (!previousItem) return { items, previousItem, moved: false };

  return {
    items: items.map((item) =>
      item.id === itemId
        ? { ...item, category: nextCategory, values: { ...item.values, __category: nextCategory } }
        : item
    ),
    previousItem,
    moved: true,
  };
}

export async function persistOptimisticMove(items, itemId, nextStatus, persist, onOptimisticMove, onRollback) {
  const move = moveItemToStatus(items, itemId, nextStatus);
  if (!move.moved) return { ...move, persisted: false };
  onOptimisticMove?.(move.items);

  try {
    const movedItem = move.items.find((item) => item.id === itemId);
    const savedItem = await persist(movedItem);
    const normalizedSavedItem = {
      ...movedItem,
      ...savedItem,
      status: savedItem?.status ?? movedItem.status,
    };
    return {
      ...move,
      items: move.items.map((item) => item.id === itemId ? normalizedSavedItem : item),
      persisted: true,
    };
  } catch (error) {
    const rolledBackItems = items.map((item) => item.id === itemId ? move.previousItem : item);
    onRollback?.(itemId, move.previousItem);
    return { ...move, items: rolledBackItems, persisted: false, error };
  }
}
