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
