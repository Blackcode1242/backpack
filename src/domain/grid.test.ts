import { describe, expect, it } from "vitest";
import { addItem, canPlace, findFirstFit, moveItem, rotateItem, updateInventorySettings } from "./grid";
import { createEmptyInventory, type InventoryItem } from "./model";

const item = (instanceId: string, width = 2, height = 2): InventoryItem => ({
  instanceId, sourceItemId: instanceId, name: instanceId, description: "", imageUrl: "", icon: "◆",
  width, height, x: 0, y: 0, rotated: false, quantity: 1, allowRotation: true
});

describe("inventory grid", () => {
  it("accepts a free footprint and rejects out-of-bounds placements", () => {
    const inventory = createEmptyInventory();
    expect(canPlace(inventory, item("a"), 0, 0)).toBe(true);
    expect(canPlace(inventory, item("a", 3, 2), 6, 0)).toBe(false);
  });

  it("prevents overlap while allowing edge-touching items", () => {
    const inventory = { ...createEmptyInventory(), items: [{ ...item("a"), x: 0, y: 0 }] };
    expect(canPlace(inventory, item("b"), 2, 0)).toBe(true);
    expect(canPlace(inventory, item("b"), 1, 0)).toBe(false);
  });

  it("finds the first available position", () => {
    const inventory = { ...createEmptyInventory(), items: [{ ...item("a"), x: 0, y: 0 }] };
    expect(findFirstFit(inventory, item("b"))).toEqual({ x: 2, y: 0 });
  });

  it("moves an item only when its new position is valid", () => {
    const inventory = { ...createEmptyInventory(), items: [{ ...item("a"), x: 0, y: 0 }] };
    expect(moveItem(inventory, "a", 3, 3)?.items[0]?.x).toBe(3);
    expect(moveItem(inventory, "a", 7, 7)).toBeNull();
  });

  it("rotates an item in place only when the rotated footprint fits", () => {
    const inventory = { ...createEmptyInventory(), gridWidth: 4, gridHeight: 5, items: [{ ...item("a", 2, 3), x: 0, y: 0 }] };
    expect(rotateItem(inventory, "a")?.items[0]?.rotated).toBe(true);
  });

  it("adds items in the first available slot", () => {
    const result = addItem(createEmptyInventory(), item("a", 1, 1));
    expect(result?.items[0]).toMatchObject({ x: 0, y: 0, rotated: false });
  });

  it("auto-rotates a long item when only the horizontal footprint fits", () => {
    const inventory = { ...createEmptyInventory(), gridWidth: 5, gridHeight: 2 };
    const result = addItem(inventory, item("rifle", 2, 5));
    expect(result?.items[0]).toMatchObject({ x: 0, y: 0, rotated: true });
  });

  it("does not shrink a grid when existing items would no longer fit", () => {
    const inventory = { ...createEmptyInventory(), items: [{ ...item("long"), width: 2, height: 5, x: 0, y: 0 }] };
    expect(updateInventorySettings(inventory, { gridHeight: 4 })).toBeNull();
  });
});
