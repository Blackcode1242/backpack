import OBR from "@owlbear-rodeo/sdk";
import { decodeInventory, encodeInventory } from "../domain/codec";
import { createEmptyInventory, normalizeInventory, type InventoryData } from "../domain/model";
import { EXTENSION_ID, INVENTORY_METADATA_KEY } from "../version";

/**
 * Persistence strategy
 * - Room metadata: survives reloads, is shared with every client (the GM can read and edit
 *   any player's backpack, even when that player is offline). Owlbear limits it to 16 KB per room.
 * - localStorage: full-fidelity copy kept in the browser as a safety net when the room is full.
 * Player metadata (the old storage) is only read once to migrate existing backpacks.
 */
const ROOM_PREFIX = `${EXTENSION_ID}/inv/`;

export type StoredInventory = { playerId: string; name: string; inventory: InventoryData };
export type InventoryStore = Map<string, StoredInventory>;

const roomKey = (playerId: string): string => ROOM_PREFIX + playerId;
const localPrefix = (): string => `${EXTENSION_ID}:${OBR.room.id}:`;

function readLocal(key: string): StoredInventory | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: string; inventory?: unknown };
    return {
      playerId: key.slice(localPrefix().length),
      name: typeof parsed.name === "string" ? parsed.name : "",
      inventory: normalizeInventory(parsed.inventory)
    };
  } catch {
    return null;
  }
}

function readAllLocal(): StoredInventory[] {
  const found: StoredInventory[] = [];
  try {
    const prefix = localPrefix();
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key || !key.startsWith(prefix)) continue;
      const entry = readLocal(key);
      if (entry) found.push(entry);
    }
  } catch {
    /* localStorage can be unavailable inside some embedded contexts. */
  }
  return found;
}

function writeLocal(entry: StoredInventory): void {
  try {
    window.localStorage.setItem(
      localPrefix() + entry.playerId,
      JSON.stringify({ name: entry.name, inventory: entry.inventory })
    );
  } catch {
    /* ignore quota or privacy-mode errors */
  }
}

export function parseRoomMetadata(metadata: Record<string, unknown>): InventoryStore {
  const store: InventoryStore = new Map();
  for (const [key, value] of Object.entries(metadata)) {
    if (!key.startsWith(ROOM_PREFIX)) continue;
    const decoded = decodeInventory(value);
    if (!decoded) continue;
    const playerId = key.slice(ROOM_PREFIX.length);
    store.set(playerId, { playerId, name: decoded.name, inventory: decoded.inventory });
  }
  return store;
}

/** Merges room data with the local copy; the most recent `updatedAt` wins. */
export function mergeWithLocal(store: InventoryStore): { store: InventoryStore; localNewer: string[] } {
  const localNewer: string[] = [];
  for (const local of readAllLocal()) {
    const remote = store.get(local.playerId);
    if (!remote || local.inventory.updatedAt > remote.inventory.updatedAt) {
      store.set(local.playerId, local);
      localNewer.push(local.playerId);
    }
  }
  return { store, localNewer };
}

export async function loadAllInventories(): Promise<{ store: InventoryStore; localNewer: string[] }> {
  const metadata = await OBR.room.getMetadata();
  return mergeWithLocal(parseRoomMetadata(metadata));
}

/** Saves to both stores. Resolves false when the room metadata could not be written (e.g. size limit). */
export async function saveInventory(entry: StoredInventory): Promise<boolean> {
  const stamped: StoredInventory = entry;
  writeLocal(stamped);
  try {
    await OBR.room.setMetadata({ [roomKey(entry.playerId)]: encodeInventory(stamped.inventory, stamped.name) });
    return true;
  } catch (error) {
    console.warn("Backpack: não foi possível gravar na sala.", error);
    return false;
  }
}

export function watchInventories(callback: (store: InventoryStore) => void): () => void {
  return OBR.room.onMetadataChange((metadata) => {
    callback(mergeWithLocal(parseRoomMetadata(metadata)).store);
  });
}

/** Reads the inventory that older versions kept in player metadata so nothing is lost on update. */
export async function readLegacyInventory(): Promise<InventoryData | null> {
  try {
    const metadata = await OBR.player.getMetadata();
    const stored = metadata[INVENTORY_METADATA_KEY];
    return stored && typeof stored === "object" ? normalizeInventory(stored) : null;
  } catch {
    return null;
  }
}

export { createEmptyInventory };
