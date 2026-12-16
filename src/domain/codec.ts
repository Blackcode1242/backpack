import { normalizeInventory, type InventoryData } from "./model";

/**
 * Compact representation used in the room metadata (shared 16 KB budget in Owlbear).
 * Items are stored as positional arrays instead of objects to save space.
 */
export type PackedInventory = {
  v: 1;
  n: string;
  w: number;
  h: number;
  s: string;
  t: number;
  i: Array<Array<string | number>>;
};

export function encodeInventory(inventory: InventoryData, ownerName: string): PackedInventory {
  return {
    v: 1,
    n: ownerName.slice(0, 60),
    w: inventory.gridWidth,
    h: inventory.gridHeight,
    s: inventory.containerStyle,
    t: inventory.updatedAt,
    i: inventory.items.map((item) => [
      item.instanceId, item.sourceItemId, item.name, item.description, item.imageUrl, item.icon,
      item.width, item.height, item.x, item.y, item.rotation, item.quantity, item.allowRotation ? 1 : 0
    ])
  };
}

export function decodeInventory(value: unknown): { name: string; inventory: InventoryData } | null {
  if (!value || typeof value !== "object") return null;
  const packed = value as Partial<PackedInventory>;
  if (packed.v !== 1 || !Array.isArray(packed.i)) return null;
  const items = packed.i.map((row) => {
    const [instanceId, sourceItemId, name, description, imageUrl, icon, width, height, x, y, rotation, quantity, allow] = Array.isArray(row) ? row : [];
    return { instanceId, sourceItemId, name, description, imageUrl, icon, width, height, x, y, rotation, quantity, allowRotation: allow !== 0 };
  });
  const inventory = normalizeInventory({
    gridWidth: packed.w, gridHeight: packed.h, containerStyle: packed.s, updatedAt: packed.t, items
  });
  return { name: typeof packed.n === "string" ? packed.n : "", inventory };
}
