import { describe, expect, it } from "vitest";
import { addItem, canPlace, findFirstFit, moveItem, rotateItem, transferItem, updateInventorySettings, updateItem } from "./grid";
import { createEmptyInventory, type InventoryItem } from "./model";

const item = (instanceId: string, width = 2, height = 2): InventoryItem => ({
  instanceId, sourceItemId: instanceId, name: instanceId, description: "", imageUrl: "", icon: "◆",
  width, height, x: 0, y: 0, rotated: false, rotation: 0, quantity: 1, allowRotation: true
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

  it("relocates an item when rotation is blocked at its current position", () => {
    const inventory = {
      ...createEmptyInventory(),
      gridWidth: 5,
      gridHeight: 5,
      items: [
        { ...item("rifle", 2, 3), x: 0, y: 0 },
        { ...item("blocker", 1, 3), x: 2, y: 0, allowRotation: false }
      ]
    };
    const result = rotateItem(inventory, "rifle");
    expect(result?.items.find((entry) => entry.instanceId === "rifle")).toMatchObject({
      rotated: true,
      x: 0,
      y: 3
    });
  });

  it("edits item details and finds room for a larger footprint", () => {
    const inventory = {
      ...createEmptyInventory(),
      gridWidth: 6,
      gridHeight: 6,
      items: [
        { ...item("case", 2, 2), x: 0, y: 0 },
        { ...item("blocker", 2, 2), x: 2, y: 0 }
      ]
    };
    const result = updateItem(inventory, "case", { name: "Maleta médica", width: 3, height: 2 });
    expect(result?.items.find((entry) => entry.instanceId === "case")).toMatchObject({
      name: "Maleta médica",
      width: 3,
      height: 2,
      x: 0,
      y: 2
    });
  });

  it("rejects edits when the new footprint cannot fit", () => {
    const inventory = {
      ...createEmptyInventory(),
      gridWidth: 2,
      gridHeight: 2,
      items: [
        { ...item("a", 1, 2), x: 0, y: 0 },
        { ...item("b", 1, 2), x: 1, y: 0 }
      ]
    };
    expect(updateItem(inventory, "a", { width: 2, height: 2 })).toBeNull();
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

  it("turns 90 degrees on every rotation and comes back after four", () => {
    let inventory = { ...createEmptyInventory(), items: [{ ...item("a", 2, 3), x: 0, y: 0 }] };
    const seen: number[] = [];
    for (let step = 0; step < 4; step += 1) {
      inventory = rotateItem(inventory, "a")!;
      seen.push(inventory.items[0]!.rotation);
    }
    expect(seen).toEqual([90, 180, 270, 0]);
    expect(inventory.items[0]!.rotated).toBe(false);
  });

  it("transfers part of a stack to another inventory", () => {
    const source = { ...createEmptyInventory(), items: [{ ...item("ammo", 1, 1), quantity: 10 }] };
    const result = transferItem(source, createEmptyInventory(), "ammo", "new-id", 4);
    expect(result?.source.items[0]?.quantity).toBe(6);
    expect(result?.destination.items[0]).toMatchObject({ instanceId: "new-id", quantity: 4 });
  });

  it("moves the whole item and refuses when the destination is full", () => {
    const source = { ...createEmptyInventory(), items: [{ ...item("kit", 2, 2) }] };
    const moved = transferItem(source, createEmptyInventory(), "kit", "k2");
    expect(moved?.source.items).toHaveLength(0);
    expect(moved?.destination.items).toHaveLength(1);
    const full = { ...createEmptyInventory(), gridWidth: 2, gridHeight: 2, items: [{ ...item("x", 2, 2) }] };
    expect(transferItem(source, full, "kit", "k3")).toBeNull();
  });
});
