import OBR from "@owlbear-rodeo/sdk";
import { INVENTORY_METADATA_KEY } from "../version";
import { createEmptyInventory, normalizeInventory, type InventoryData } from "../domain/model";

export async function loadOwnInventory(): Promise<InventoryData> {
  const metadata = await OBR.player.getMetadata();
  return normalizeInventory(metadata[INVENTORY_METADATA_KEY]);
}

export async function saveOwnInventory(inventory: InventoryData): Promise<void> {
  await OBR.player.setMetadata({
    [INVENTORY_METADATA_KEY]: { ...inventory, updatedAt: Date.now() }
  });
}

export async function ensureOwnInventory(): Promise<InventoryData> {
  const metadata = await OBR.player.getMetadata();
  const stored = metadata[INVENTORY_METADATA_KEY];
  if (stored && typeof stored === "object") return normalizeInventory(stored);
  const initial = createEmptyInventory();
  await saveOwnInventory(initial);
  return initial;
}
