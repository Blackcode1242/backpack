import OBR from "@owlbear-rodeo/sdk";
import { createEmptyInventory, type InventoryData } from "./domain/model";
import { getPartyMembers, inventoryFromMember, sendAdminCommand, type PartyMember } from "./obr/integration";
import { ensureOwnInventory, saveOwnInventory } from "./obr/storage";
import { mountInventoryApp, type InventoryAppState } from "./ui/app";
import { EXTENSION_ID, VERSION } from "./version";
import "./style.css";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Backpack: elemento #app não encontrado.");

if (!OBR.isAvailable) {
  root.innerHTML = `<main class="offline-screen"><span class="brand-mark">B</span><h1>Backpack</h1><p>Abra esta extensão dentro de uma sala do Owlbear Rodeo.</p></main>`;
} else {
  void OBR.onReady(async () => {
    try {
      let [role, ownPlayerId, ownPlayerName, inventory] = await Promise.all([
        OBR.player.getRole(),
        OBR.player.getId(),
        OBR.player.getName(),
        ensureOwnInventory()
      ]);
      let ownInventory = inventory;
      let players: PartyMember[] = [];
      const params = new URLSearchParams(window.location.search);
      const fullscreen = params.get("fullscreen") === "1";
      let selectedPlayerId = params.get("player") || ownPlayerId;

      const refreshPlayers = async (): Promise<void> => {
        players = await getPartyMembers();
        if (!players.some((player) => player.id === selectedPlayerId)) selectedPlayerId = ownPlayerId;
        render();
      };

      const selectedMember = (): PartyMember | undefined => players.find((player) => player.id === selectedPlayerId);
      const getState = (): InventoryAppState => {
        const member = selectedMember();
        const selectedName = member?.name || (selectedPlayerId === ownPlayerId
          ? ownPlayerName
          : `Jogador ${selectedPlayerId.slice(0, 7)}`);
        return {
          role,
          ownPlayerId,
          selectedPlayerId,
          selectedPlayerName: selectedName,
          players,
          inventory: selectedPlayerId === ownPlayerId
            ? ownInventory
            : member ? inventoryFromMember(member) : createEmptyInventory(),
          fullscreen
        };
      };

      let rerender: () => void = () => undefined;
      const render = (): void => rerender();
      const appActions = {
        onSelectPlayer: (playerId: string): void => {
          selectedPlayerId = playerId;
          render();
        },
        onSaveOwnInventory: async (next: InventoryData): Promise<void> => {
          await saveOwnInventory(next);
          ownInventory = next;
          render();
        },
        onAdminCommand: async (playerId: string, command: Parameters<typeof sendAdminCommand>[1]): Promise<void> => {
          try {
            await sendAdminCommand(playerId, command);
            await OBR.notification.show("Comando enviado ao inventário do jogador.", "SUCCESS");
          } catch (error) {
            console.error("Backpack: falha ao enviar comando administrativo.", error);
            await OBR.notification.show(error instanceof Error ? error.message : "Não foi possível atualizar o inventário.", "ERROR");
          }
        },
        onChooseImage: async (): Promise<string | null> => {
          const chosen = await OBR.assets.downloadImages(false);
          const first = chosen && chosen[0];
          return first?.image?.url || null;
        },
        onExpand: (playerId: string): void => {
          const url = new URL(window.location.href);
          url.searchParams.set("fullscreen", "1");
          url.searchParams.set("player", playerId);
          void OBR.modal.open({
            id: EXTENSION_ID + "/full-inventory",
            url: url.toString(),
            width: 1280,
            height: 900,
            fullScreen: true,
            hidePaper: true
          }).then(() => OBR.action.close()).catch((error) => console.error("Backpack: não foi possível abrir a mochila.", error));
        },
        onCloseFullscreen: (): void => {
          void OBR.modal.close(EXTENSION_ID + "/full-inventory");
        }
      };

      rerender = mountInventoryApp(root!, getState, appActions);
      await refreshPlayers();

      const openForPlayer = async (): Promise<void> => {
        if (role !== "PLAYER" || fullscreen) return;
        const url = new URL(window.location.href);
        url.searchParams.set("fullscreen", "1");
        url.searchParams.set("player", ownPlayerId);
        await OBR.modal.open({ id: EXTENSION_ID + "/full-inventory", url: url.toString(), width: 1280, height: 900, fullScreen: true, hidePaper: true });
        await OBR.action.close().catch(() => undefined);
      };
      try {
        if (await OBR.action.isOpen()) await openForPlayer();
        OBR.action.onOpenChange((open) => { if (open) void openForPlayer(); });
      } catch (error) {
        console.warn("Backpack: não foi possível observar a abertura da extensão.", error);
      }

      const stopParty = OBR.party.onChange(() => { void refreshPlayers(); });
      const stopPlayer = OBR.player.onChange(async (player) => {
        role = player.role;
        if (role !== "GM") selectedPlayerId = ownPlayerId;
        ownInventory = await ensureOwnInventory();
        await refreshPlayers();
      });

      window.addEventListener("pagehide", () => {
        stopParty();
        stopPlayer();
      }, { once: true });

      console.info(`Backpack ${VERSION} connected to Owlbear Rodeo.`);
    } catch (error) {
      console.error("Backpack: initialization failed.", error);
      root!.innerHTML = `<main class="offline-screen"><span class="brand-mark">!</span><h1>Não foi possível abrir o inventário</h1><p>Verifique a conexão com o Owlbear Rodeo e tente novamente.</p></main>`;
    }
  });
}
