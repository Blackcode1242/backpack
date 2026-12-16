import OBR from "@owlbear-rodeo/sdk";
import { addItem } from "../domain/grid";
import { createEmptyInventory, createItemInstance, type ItemTemplate } from "../domain/model";
import { ITEM_BANK_CHANNEL, ITEM_DELIVERY_CHANNEL } from "../version";
import { loadAllInventories, saveInventory } from "./storage";

export type PartyMember = {
  id: string;
  connectionId: string;
  role: "GM" | "PLAYER";
  name?: string;
  color?: string;
};

function asMember(value: unknown): PartyMember | null {
  if (!value || typeof value !== "object") return null;
  const player = value as Record<string, unknown>;
  if (typeof player.id !== "string") return null;
  return {
    id: player.id,
    connectionId: typeof player.connectionId === "string" ? player.connectionId : "",
    role: player.role === "GM" ? "GM" : "PLAYER",
    name: typeof player.name === "string" ? player.name : undefined,
    color: typeof player.color === "string" ? player.color : undefined
  };
}

/** Everyone currently connected to the room, including the local player. */
export async function getPartyMembers(): Promise<PartyMember[]> {
  const [others, id, name, role, color, connectionId] = await Promise.all([
    OBR.party.getPlayers(),
    OBR.player.getId(),
    OBR.player.getName(),
    OBR.player.getRole(),
    OBR.player.getColor(),
    OBR.player.getConnectionId()
  ]);
  const members = (others as unknown[]).map(asMember).filter((member): member is PartyMember => member !== null);
  members.push({ id, connectionId, name, role, color });
  return members.sort((a, b) => (a.name || "").localeCompare(b.name || "") || a.id.localeCompare(b.id));
}

async function isGmSender(connectionId: string): Promise<boolean> {
  // Owlbear's party list may omit the local player. Include the local identity
  // so a GM can also send an item to their own Backpack.
  const [members, ownConnectionId, ownRole] = await Promise.all([
    OBR.party.getPlayers() as Promise<unknown[]>,
    OBR.player.getConnectionId(),
    OBR.player.getRole()
  ]);
  if (ownRole === "GM" && ownConnectionId === connectionId) return true;
  return members.some((entry) => {
    const player = asMember(entry);
    return player?.connectionId === connectionId && player.role === "GM";
  });
}

/** Adds an item straight into any inventory stored in the room (works for offline players too). */
export async function deliverItem(targetPlayerId: string, targetName: string, template: ItemTemplate): Promise<string | null> {
  const { store } = await loadAllInventories();
  const current = store.get(targetPlayerId)?.inventory ?? createEmptyInventory();
  const next = addItem(current, createItemInstance(template, crypto.randomUUID()));
  if (!next) return "Não há espaço livre para esse item.";
  await saveInventory({ playerId: targetPlayerId, name: store.get(targetPlayerId)?.name || targetName, inventory: next });
  return null;
}

/**
 * Receives items sent through broadcast by an item bank. Only messages whose sender is a GM are accepted.
 * The UI refreshes by itself because the inventory lives in the room metadata.
 */
export function listenForDeliveries(): () => void {
  const handle = (event: { data: unknown; connectionId: string }): void => {
    const data = event.data as { targetPlayerId?: string; item?: ItemTemplate };
    if (!data?.targetPlayerId || !data.item) return;
    void (async () => {
      const ownId = await OBR.player.getId();
      if (data.targetPlayerId !== ownId) return;
      if (!(await isGmSender(event.connectionId))) {
        void OBR.notification.show("Entrega recusada: origem não autorizada.", "ERROR");
        return;
      }
      try {
        const failure = await deliverItem(ownId, await OBR.player.getName(), data.item!);
        if (failure) void OBR.notification.show("Sua mochila não tem espaço para esse item.", "WARNING");
        else void OBR.notification.show(`${data.item!.name || data.item!.nome || "Item"} foi adicionado à sua mochila.`, "SUCCESS");
      } catch (error) {
        console.error("Backpack: falha ao receber item.", error);
        void OBR.notification.show("Não foi possível receber o item.", "ERROR");
      }
    })();
  };
  const stopA = OBR.broadcast.onMessage(ITEM_DELIVERY_CHANNEL, handle);
  const stopB = OBR.broadcast.onMessage(ITEM_BANK_CHANNEL, handle);
  return () => { stopA(); stopB(); };
}

/** Public helper kept for other extensions that run inside the same page. */
export async function sendItemDelivery(targetPlayerId: string, item: ItemTemplate): Promise<void> {
  if (await OBR.player.getRole() !== "GM") throw new Error("Somente o Mestre pode enviar itens.");
  await OBR.broadcast.sendMessage(ITEM_DELIVERY_CHANNEL, { targetPlayerId, item });
}
