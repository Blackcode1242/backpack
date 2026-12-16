import OBR from "@owlbear-rodeo/sdk";
import { transferItem } from "./domain/grid";
import { createEmptyInventory, type InventoryData } from "./domain/model";
import { getPartyMembers, type PartyMember } from "./obr/integration";
import {
  loadAllInventories, readLegacyInventory, saveInventory, watchInventories,
  type InventoryStore
} from "./obr/storage";
import { mountInventoryApp, type DirectoryEntry, type InventoryAppState } from "./ui/app";
import { EXTENSION_ID, VERSION } from "./version";
import "./style.css";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Backpack: elemento #app não encontrado.");

if (!OBR.isAvailable) {
  root.innerHTML = `<main class="offline-screen"><span class="brand-mark">B</span><h1>Backpack</h1><p>Abra esta extensão dentro de uma sala do Owlbear Rodeo.</p></main>`;
} else {
  void OBR.onReady(async () => {
    try {
      let role = await OBR.player.getRole();
      const ownPlayerId = OBR.player.id;
      const ownPlayerName = await OBR.player.getName();
      let members: PartyMember[] = [];
      const params = new URLSearchParams(window.location.search);
      const fullscreen = params.get("fullscreen") === "1";
      let selectedPlayerId = params.get("player") || ownPlayerId;

      const loaded = await loadAllInventories();
      const store: InventoryStore = loaded.store;

      // Older versions kept the backpack in player metadata, which Owlbear discards on reload. Adopt it once.
      if (!store.has(ownPlayerId)) {
        const legacy = await readLegacyInventory();
        if (legacy) {
          store.set(ownPlayerId, { playerId: ownPlayerId, name: ownPlayerName, inventory: legacy });
          await saveInventory(store.get(ownPlayerId)!);
        }
      } else if (loaded.localNewer.includes(ownPlayerId)) {
        // The browser copy is newer than the room copy (e.g. the room was full earlier): push it back.
        await saveInventory(store.get(ownPlayerId)!);
      }

      const nameOf = (id: string): string => {
        const member = members.find((entry) => entry.id === id);
        if (member?.name) return member.name;
        if (id === ownPlayerId) return ownPlayerName;
        return store.get(id)?.name || `Jogador ${id.slice(0, 7)}`;
      };

      const buildDirectory = (): DirectoryEntry[] => {
        const entries = new Map<string, DirectoryEntry>();
        for (const [id, stored] of store) {
          entries.set(id, { id, name: stored.name || `Jogador ${id.slice(0, 7)}`, role: "UNKNOWN", online: false });
        }
        for (const member of members) {
          entries.set(member.id, { id: member.id, name: member.name || nameOf(member.id), role: member.role, online: true });
        }
        if (!entries.has(ownPlayerId)) entries.set(ownPlayerId, { id: ownPlayerId, name: ownPlayerName, role, online: true });
        const list = [...entries.values()];
        if (role !== "GM") return list.filter((entry) => entry.id === ownPlayerId);
        return list.sort((a, b) => Number(b.id === ownPlayerId) - Number(a.id === ownPlayerId) || a.name.localeCompare(b.name));
      };

      const inventoryOf = (id: string): InventoryData => store.get(id)?.inventory ?? createEmptyInventory();

      let rerender: () => void = () => undefined;
      let saveQueue: Promise<unknown> = Promise.resolve();
      let warnedAboutLimit = false;

      const persist = (id: string): void => {
        const entry = store.get(id);
        if (!entry) return;
        const snapshot = { ...entry };
        saveQueue = saveQueue.then(() => saveInventory(snapshot)).then((savedInRoom) => {
          if (!savedInRoom && !warnedAboutLimit) {
            warnedAboutLimit = true;
            void OBR.notification.show("A sala está sem espaço para guardar tudo. A mochila foi salva somente neste navegador.", "WARNING");
          }
        }).catch((error) => console.error("Backpack: falha ao salvar.", error));
      };

      const putInventory = (id: string, inventory: InventoryData): void => {
        store.set(id, { playerId: id, name: nameOf(id), inventory: { ...inventory, updatedAt: Date.now() } });
        persist(id);
      };

      const getState = (): InventoryAppState => {
        if (role !== "GM") selectedPlayerId = ownPlayerId;
        return {
          role,
          ownPlayerId,
          selectedPlayerId,
          selectedPlayerName: nameOf(selectedPlayerId),
          directory: buildDirectory(),
          inventory: inventoryOf(selectedPlayerId),
          fullscreen
        };
      };

      const openFullscreen = async (playerId: string): Promise<void> => {
        const url = new URL(window.location.href);
        url.searchParams.set("fullscreen", "1");
        url.searchParams.set("player", playerId);
        await OBR.modal.open({
          id: EXTENSION_ID + "/full-inventory",
          url: url.toString(),
          width: 1280,
          height: 900,
          fullScreen: true,
          hidePaper: true
        });
        await OBR.action.close().catch(() => undefined);
      };

      // Load the party before the first paint so the opening animation is not interrupted by a second render.
      members = await getPartyMembers();

      rerender = mountInventoryApp(root, getState, {
        onSelectPlayer: (id) => { selectedPlayerId = id; rerender(); },
        onSaveInventory: (id, inventory) => {
          if (role !== "GM" && id !== ownPlayerId) return;
          putInventory(id, inventory);
          rerender();
        },
        onTransfer: async (fromId, toId, itemId, quantity) => {
          if (role !== "GM") return "Somente o Mestre pode passar itens entre inventários.";
          const result = transferItem(inventoryOf(fromId), inventoryOf(toId), itemId, crypto.randomUUID(), quantity);
          if (!result) return "O inventário de destino não tem espaço livre para esse item.";
          putInventory(fromId, result.source);
          putInventory(toId, result.destination);
          rerender();
          return null;
        },
        onChooseImage: async () => {
          const chosen = await OBR.assets.downloadImages(false);
          return chosen?.[0]?.image?.url || null;
        },
        onExpand: (id) => { void openFullscreen(id).catch((error) => console.error("Backpack: não foi possível abrir a mochila.", error)); },
        onCloseFullscreen: () => { void OBR.modal.close(EXTENSION_ID + "/full-inventory"); }
      });

      const refreshMembers = async (): Promise<void> => {
        members = await getPartyMembers();
        rerender();
      };
      // Players go straight to the full-screen bag when they open the extension.
      const openForPlayer = async (): Promise<void> => {
        if (role !== "PLAYER" || fullscreen) return;
        await openFullscreen(ownPlayerId);
      };
      try {
        if (await OBR.action.isOpen()) await openForPlayer();
        OBR.action.onOpenChange((open) => { if (open) void openForPlayer(); });
      } catch (error) {
        console.warn("Backpack: não foi possível observar a abertura da extensão.", error);
      }

      const stopInventories = watchInventories((incoming) => {
        let changed = false;
        for (const [id, entry] of incoming) {
          const current = store.get(id);
          // Ignore echoes of our own writes; only newer data replaces what we already show.
          if (!current || entry.inventory.updatedAt > current.inventory.updatedAt) {
            store.set(id, entry);
            changed = true;
          }
        }
        if (changed) rerender();
      });
      const stopParty = OBR.party.onChange(() => { void refreshMembers(); });
      const stopPlayer = OBR.player.onChange((player) => {
        role = player.role;
        void refreshMembers();
      });

      window.addEventListener("pagehide", () => { stopInventories(); stopParty(); stopPlayer(); }, { once: true });
      console.info(`Backpack ${VERSION} connected to Owlbear Rodeo.`);
    } catch (error) {
      console.error("Backpack: initialization failed.", error);
      root.innerHTML = `<main class="offline-screen"><span class="brand-mark">!</span><h1>Não foi possível abrir o inventário</h1><p>Verifique a conexão com o Owlbear Rodeo e tente novamente.</p></main>`;
    }
  });
}
