import OBR from "@owlbear-rodeo/sdk";
import { addItem, moveItem, removeItem, rotateItem, updateInventorySettings, updateItem } from "../domain/grid";
import { createItemInstance, normalizeInventory, type InventoryData, type ItemPatch, type ItemTemplate } from "../domain/model";
import { INVENTORY_METADATA_KEY, ITEM_DELIVERY_CHANNEL, ITEM_BANK_CHANNEL, SYNC_CHANNEL } from "../version";
import { loadOwnInventory, saveOwnInventory } from "./storage";

export type PartyMember = {
  id: string;
  connectionId: string;
  role: "GM" | "PLAYER";
  name?: string;
  color?: string;
  metadata?: Record<string, unknown>;
};

export type AdminCommand =
  | { action: "add"; item: ItemTemplate }
  | { action: "move"; instanceId: string; x: number; y: number }
  | { action: "rotate"; instanceId: string }
  | { action: "remove"; instanceId: string }
  | { action: "update"; instanceId: string; patch: ItemPatch }
  | { action: "settings"; gridWidth?: number; gridHeight?: number; containerStyle?: InventoryData["containerStyle"] };

type SyncEnvelope = {
  type: "command" | "command-result";
  targetPlayerId?: string;
  commandId?: string;
  command?: AdminCommand;
  ok?: boolean;
  message?: string;
  recipientPlayerId?: string;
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
    color: typeof player.color === "string" ? player.color : undefined,
    metadata: player.metadata && typeof player.metadata === "object"
      ? player.metadata as Record<string, unknown>
      : undefined
  };
}

export async function getPartyMembers(): Promise<PartyMember[]> {
  const [others, id, name, role, metadata, color] = await Promise.all([
    OBR.party.getPlayers(),
    OBR.player.getId(),
    OBR.player.getName(),
    OBR.player.getRole(),
    OBR.player.getMetadata(),
    OBR.player.getColor()
  ]);
  const members = (others as unknown[]).map(asMember).filter((member): member is PartyMember => member !== null);
  members.push({ id, connectionId: await OBR.player.getConnectionId(), name, role, metadata, color });
  return members.sort((a, b) => a.name?.localeCompare(b.name || "") || a.id.localeCompare(b.id));
}

export function inventoryFromMember(member: PartyMember): InventoryData {
  return normalizeInventory(member.metadata?.[INVENTORY_METADATA_KEY]);
}

async function isGmSender(connectionId: string): Promise<boolean> {
  const members = await OBR.party.getPlayers() as unknown[];
  return members.some((entry) => {
    const player = asMember(entry);
    return player?.connectionId === connectionId && player.role === "GM";
  });
}

async function applyCommand(command: AdminCommand): Promise<{ inventory: InventoryData; changed: boolean; message: string }> {
  let inventory = await loadOwnInventory();
  let next: InventoryData | null = null;
  switch (command.action) {
    case "add": {
      const item = createItemInstance(command.item, crypto.randomUUID());
      next = addItem(inventory, item);
      if (!next) return { inventory, changed: false, message: "Não há espaço livre para esse item." };
      break;
    }
    case "move":
      next = moveItem(inventory, command.instanceId, command.x, command.y);
      if (!next) return { inventory, changed: false, message: "A posição escolhida está ocupada ou fora da mochila." };
      break;
    case "rotate":
      next = rotateItem(inventory, command.instanceId);
      if (!next) return { inventory, changed: false, message: "O item não pode girar nessa posição." };
      break;
    case "remove":
      next = removeItem(inventory, command.instanceId);
      break;
    case "update":
      next = updateItem(inventory, command.instanceId, command.patch);
      if (!next) return { inventory, changed: false, message: "As alterações não cabem na mochila ou o item não foi encontrado." };
      break;
    case "settings":
      next = updateInventorySettings(inventory, {
        gridWidth: command.gridWidth,
        gridHeight: command.gridHeight,
        containerStyle: command.containerStyle
      });
      if (!next) return { inventory, changed: false, message: "A nova grade não comporta a organização atual." };
      break;
  }
  await saveOwnInventory(next);
  return { inventory: next, changed: true, message: "Inventário atualizado." };
}

async function acknowledge(commandId: string, recipientPlayerId: string, ok: boolean, message: string): Promise<void> {
  const response: SyncEnvelope = { type: "command-result", commandId, recipientPlayerId, ok, message };
  await OBR.broadcast.sendMessage(SYNC_CHANNEL, response).catch(() => undefined);
}

export function listenForAdminCommands(onInventoryChanged: (inventory: InventoryData) => void): () => void {
  const stopSync = OBR.broadcast.onMessage(SYNC_CHANNEL, (event) => {
    const data = event.data as SyncEnvelope;
    if (!data || data.type !== "command" || !data.targetPlayerId || !data.command || !data.commandId) return;
    void (async () => {
      const ownId = await OBR.player.getId();
      if (data.targetPlayerId !== ownId) return;
      if (!(await isGmSender(event.connectionId))) {
        await acknowledge(data.commandId!, ownId, false, "Comando não autorizado.");
        return;
      }
      try {
        const result = await applyCommand(data.command!);
        if (result.changed) onInventoryChanged(result.inventory);
        await acknowledge(data.commandId!, ownId, result.changed, result.message);
        if (!result.changed) OBR.notification.show(result.message, "WARNING");
      } catch (error) {
        console.error("Backpack: falha ao aplicar comando do Mestre.", error);
        await acknowledge(data.commandId!, ownId, false, "Não foi possível atualizar o inventário.");
      }
    })();
  });

  const handleDelivery = (event: { data: unknown; connectionId: string }): void => {
    const data = event.data as { targetPlayerId?: string; item?: ItemTemplate; type?: string };
    if (!data?.targetPlayerId || !data.item) return;
    void (async () => {
      const ownId = await OBR.player.getId();
      if (data.targetPlayerId !== ownId) return;
      if (!(await isGmSender(event.connectionId))) {
        OBR.notification.show("Entrega recusada: origem não autorizada.", "ERROR");
        return;
      }
      try {
        const inventory = await loadOwnInventory();
        const item = createItemInstance(data.item!, crypto.randomUUID());
        const next = addItem(inventory, item);
        if (!next) {
          OBR.notification.show("Sua mochila não tem espaço para esse item.", "WARNING");
          return;
        }
        await saveOwnInventory(next);
        onInventoryChanged(next);
        OBR.notification.show(`${item.name} foi adicionado à sua mochila.`, "SUCCESS");
      } catch (error) {
        console.error("Backpack: falha ao receber item.", error);
        OBR.notification.show("Não foi possível receber o item.", "ERROR");
      }
    })();
  };
  const stopDelivery = OBR.broadcast.onMessage(ITEM_DELIVERY_CHANNEL, handleDelivery);
  const stopBankDelivery = OBR.broadcast.onMessage(ITEM_BANK_CHANNEL, handleDelivery);
  return () => { stopSync(); stopDelivery(); stopBankDelivery(); };
}

export async function sendAdminCommand(
  targetPlayerId: string,
  command: AdminCommand
): Promise<void> {
  if (await OBR.player.getRole() !== "GM") throw new Error("Somente o Mestre pode administrar outros inventários.");
  const ownId = await OBR.player.getId();
  if (targetPlayerId === ownId) {
    throw new Error("O inventário do próprio Mestre deve ser atualizado localmente.");
  }
  const envelope: SyncEnvelope = {
    type: "command",
    targetPlayerId,
    commandId: crypto.randomUUID(),
    command
  };
  await OBR.broadcast.sendMessage(SYNC_CHANNEL, envelope);
}

export async function sendItemDelivery(targetPlayerId: string, item: ItemTemplate): Promise<void> {
  if (await OBR.player.getRole() !== "GM") throw new Error("Somente o Mestre pode enviar itens.");
  const ownId = await OBR.player.getId();
  if (targetPlayerId === ownId) {
    const result = await applyCommand({ action: "add", item });
    if (!result.changed) throw new Error(result.message);
    return;
  }
  await OBR.broadcast.sendMessage(ITEM_DELIVERY_CHANNEL, { targetPlayerId, item });
}
