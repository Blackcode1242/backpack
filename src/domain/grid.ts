import type { InventoryData, InventoryItem, ItemPatch } from "./model";

export type Footprint = { width: number; height: number };

export function getFootprint(item: InventoryItem, rotated = item.rotated): Footprint {
  return rotated
    ? { width: item.height, height: item.width }
    : { width: item.width, height: item.height };
}

function overlaps(
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

export function canPlace(
  inventory: Pick<InventoryData, "gridWidth" | "gridHeight" | "items">,
  item: InventoryItem,
  x: number,
  y: number,
  rotated = item.rotated
): boolean {
  const footprint = getFootprint(item, rotated);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return false;
  if (x + footprint.width > inventory.gridWidth || y + footprint.height > inventory.gridHeight) return false;
  return inventory.items.every((other) => {
    if (other.instanceId === item.instanceId) return true;
    const otherFootprint = getFootprint(other);
    return !overlaps(
      x, y, footprint.width, footprint.height,
      other.x, other.y, otherFootprint.width, otherFootprint.height
    );
  });
}

export function findFirstFit(
  inventory: Pick<InventoryData, "gridWidth" | "gridHeight" | "items">,
  item: InventoryItem,
  rotated = false
): { x: number; y: number } | null {
  for (let y = 0; y < inventory.gridHeight; y += 1) {
    for (let x = 0; x < inventory.gridWidth; x += 1) {
      if (canPlace(inventory, item, x, y, rotated)) return { x, y };
    }
  }
  return null;
}

export function moveItem(
  inventory: InventoryData,
  instanceId: string,
  x: number,
  y: number
): InventoryData | null {
  const item = inventory.items.find((entry) => entry.instanceId === instanceId);
  if (!item || !canPlace(inventory, item, x, y)) return null;
  return {
    ...inventory,
    items: inventory.items.map((entry) => entry.instanceId === instanceId ? { ...entry, x, y } : entry),
    updatedAt: Date.now()
  };
}

export function rotateItem(inventory: InventoryData, instanceId: string): InventoryData | null {
  const item = inventory.items.find((entry) => entry.instanceId === instanceId);
  if (!item || !item.allowRotation) return null;
  const rotated = !item.rotated;
  const otherItems = inventory.items.filter((entry) => entry.instanceId !== instanceId);
  const withoutItem = { ...inventory, items: otherItems };
  const position = canPlace(withoutItem, item, item.x, item.y, rotated)
    ? { x: item.x, y: item.y }
    : findFirstFit(withoutItem, item, rotated);
  if (!position) return null;
  return {
    ...inventory,
    items: inventory.items.map((entry) => entry.instanceId === instanceId ? { ...entry, ...position, rotated } : entry),
    updatedAt: Date.now()
  };
}

export function updateItem(inventory: InventoryData, instanceId: string, patch: ItemPatch): InventoryData | null {
  const item = inventory.items.find((entry) => entry.instanceId === instanceId);
  if (!item) return null;

  const withoutItem: InventoryData = {
    ...inventory,
    items: inventory.items.filter((entry) => entry.instanceId !== instanceId)
  };
  const updated: InventoryItem = {
    ...item,
    ...patch,
    width: Math.max(1, Math.min(16, Math.floor(Number(patch.width ?? item.width) || 1))),
    height: Math.max(1, Math.min(16, Math.floor(Number(patch.height ?? item.height) || 1))),
    quantity: Math.max(1, Math.min(999, Math.floor(Number(patch.quantity ?? item.quantity) || 1))),
    allowRotation: patch.allowRotation ?? item.allowRotation
  };
  if (!updated.allowRotation) updated.rotated = false;

  const orientations = updated.allowRotation && updated.rotated
    ? [true, false]
    : updated.allowRotation
      ? [false, true]
      : [false];
  for (const rotated of orientations) {
    const currentPosition = canPlace(withoutItem, updated, item.x, item.y, rotated)
      ? { x: item.x, y: item.y }
      : findFirstFit(withoutItem, updated, rotated);
    if (currentPosition) {
      return {
        ...withoutItem,
        items: [...withoutItem.items, { ...updated, ...currentPosition, rotated }],
        updatedAt: Date.now()
      };
    }
  }
  return null;
}

export function addItem(inventory: InventoryData, item: InventoryItem): InventoryData | null {
  if (inventory.items.some((entry) => entry.instanceId === item.instanceId)) return null;
  const normalPosition = findFirstFit(inventory, item, false);
  if (normalPosition) {
    return {
      ...inventory,
      items: [...inventory.items, { ...item, ...normalPosition, rotated: false }],
      updatedAt: Date.now()
    };
  }
  if (!item.allowRotation) return null;
  const rotatedPosition = findFirstFit(inventory, item, true);
  if (!rotatedPosition) return null;
  return {
    ...inventory,
    items: [...inventory.items, { ...item, ...rotatedPosition, rotated: true }],
    updatedAt: Date.now()
  };
}

export function removeItem(inventory: InventoryData, instanceId: string): InventoryData {
  return {
    ...inventory,
    items: inventory.items.filter((item) => item.instanceId !== instanceId),
    updatedAt: Date.now()
  };
}

export function updateInventorySettings(
  inventory: InventoryData,
  patch: Partial<Pick<InventoryData, "gridWidth" | "gridHeight" | "containerStyle">>
): InventoryData | null {
  const next = { ...inventory, ...patch };
  if (next.items.some((item) => {
    const footprint = getFootprint(item);
    return item.x + footprint.width > next.gridWidth || item.y + footprint.height > next.gridHeight;
  })) return null;
  for (let index = 0; index < next.items.length; index += 1) {
    const item = next.items[index]!;
    if (!canPlace({ ...next, items: next.items.slice(0, index) }, item, item.x, item.y)) return null;
  }
  return { ...next, updatedAt: Date.now() };
}
