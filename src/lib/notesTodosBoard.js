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
