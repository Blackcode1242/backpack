import { addItem, moveItem, rotateItem, getFootprint, updateInventorySettings } from "../domain/grid";
import { createItemInstance, type ContainerStyle, type InventoryData, type ItemTemplate } from "../domain/model";
import type { AdminCommand, PartyMember } from "../obr/integration";

export type InventoryAppState = {
  role: "GM" | "PLAYER";
  ownPlayerId: string;
  selectedPlayerId: string;
  selectedPlayerName: string;
  players: PartyMember[];
  inventory: InventoryData;
};

export type InventoryAppActions = {
  onSelectPlayer: (playerId: string) => void;
  onSaveOwnInventory: (inventory: InventoryData) => Promise<void>;
  onAdminCommand: (playerId: string, command: AdminCommand) => Promise<void>;
  onExpand: () => void;
};

const STYLE_LABELS: Record<ContainerStyle, string> = {
  adventurer: "Aventureiro",
  tactical: "Tático",
  case: "Maleta rígida"
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character] || character);
}

function safeImageUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function selectedItemMarkup(state: InventoryAppState, selectedItemId: string): string {
  const item = state.inventory.items.find((entry) => entry.instanceId === selectedItemId);
  if (!item) {
    return `<div class="inspect-empty"><span class="inspect-symbol">⌖</span><strong>Inspecione um item</strong><p>Selecione um objeto na mochila para ver seus detalhes.</p></div>`;
  }
  const footprint = getFootprint(item);
  const image = safeImageUrl(item.imageUrl);
  return `
    <div class="inspect-art">${image ? `<img src="${escapeHtml(image)}" alt="">` : `<span>${escapeHtml(item.icon)}</span>`}</div>
    <div class="inspect-heading"><div><span class="eyebrow">OBJETO</span><h2>${escapeHtml(item.name)}</h2></div><span class="item-count">×${item.quantity}</span></div>
    <p class="inspect-description">${escapeHtml(item.description || "Sem descrição cadastrada.")}</p>
    <div class="inspect-meta"><span>ESPAÇO</span><b>${footprint.width} × ${footprint.height}</b><span>ORIENTAÇÃO</span><b>${item.rotated ? "Horizontal" : "Vertical"}</b></div>
    <div class="inspect-actions">
      <button class="button secondary" data-action="rotate" data-item-id="${escapeHtml(item.instanceId)}" ${item.allowRotation ? "" : "disabled"}>↻ Girar</button>
      ${state.role === "GM" ? `<button class="button danger" data-action="remove" data-item-id="${escapeHtml(item.instanceId)}">Remover</button>` : ""}
    </div>`;
}

function itemMarkup(state: InventoryAppState, selectedItemId: string): string {
  const { inventory } = state;
  return inventory.items.map((item) => {
    const footprint = getFootprint(item);
    const selected = selectedItemId === item.instanceId;
    const image = safeImageUrl(item.imageUrl);
    return `
      <button class="inventory-item ${selected ? "selected" : ""}" draggable="true"
        data-item-id="${escapeHtml(item.instanceId)}" data-name="${escapeHtml(item.name)}"
        data-description="${escapeHtml(item.description || item.name)}"
        aria-label="${escapeHtml(item.name)}"
        style="left:${(item.x / inventory.gridWidth) * 100}%;top:${(item.y / inventory.gridHeight) * 100}%;width:${(footprint.width / inventory.gridWidth) * 100}%;height:${(footprint.height / inventory.gridHeight) * 100}%">
        ${image ? `<img src="${escapeHtml(image)}" alt="" draggable="false">` : `<span class="item-glyph">${escapeHtml(item.icon)}</span>`}
        ${item.quantity > 1 ? `<span class="item-quantity">${item.quantity}</span>` : ""}
        <span class="item-name">${escapeHtml(item.name)}</span>
      </button>`;
  }).join("");
}

function gridMarkup(state: InventoryAppState, selectedItemId: string): string {
  const cells = Array.from({ length: state.inventory.gridWidth * state.inventory.gridHeight }, (_, index) => {
    const x = index % state.inventory.gridWidth;
    const y = Math.floor(index / state.inventory.gridWidth);
    return `<div class="grid-cell" data-cell-x="${x}" data-cell-y="${y}" aria-hidden="true"></div>`;
  }).join("");
  return `
    <div class="grid-frame">
      <div class="grid-topline"><span>COMPARTIMENTO PRINCIPAL</span><span>${state.inventory.gridWidth} × ${state.inventory.gridHeight}</span></div>
      <div class="inventory-grid" style="--grid-cols:${state.inventory.gridWidth};--grid-rows:${state.inventory.gridHeight}">
        <div class="grid-cells">${cells}</div>
        <div class="grid-items">${itemMarkup(state, selectedItemId)}</div>
      </div>
      <div class="grid-footline"><span>ARRASTE PARA ORGANIZAR</span><span>↻ CLIQUE PARA INSPECIONAR</span></div>
    </div>`;
}

function playerOptions(state: InventoryAppState): string {
  return state.players.map((player) => {
    const label = player.name || (player.id === state.ownPlayerId ? state.selectedPlayerName : `Jogador ${player.id.slice(0, 7)}`);
    const role = player.role === "GM" ? "MESTRE" : "JOGADOR";
    return `<option value="${escapeHtml(player.id)}" ${player.id === state.selectedPlayerId ? "selected" : ""}>${escapeHtml(label)} · ${role}</option>`;
  }).join("");
}

function dialogsMarkup(state: InventoryAppState): string {
  if (state.role !== "GM") return "";
  return `
    <dialog id="add-item-dialog" class="backpack-dialog">
      <form id="add-item-form" method="dialog">
        <div class="dialog-heading"><div><span class="eyebrow">NOVO OBJETO</span><h2>Adicionar à mochila</h2></div><button class="icon-button" value="cancel" aria-label="Fechar">×</button></div>
        <label>Nome do item<input name="name" maxlength="100" required placeholder="Ex.: Kit de primeiros socorros"></label>
        <label>Descrição<textarea name="description" rows="3" maxlength="2000" placeholder="Descrição que aparecerá ao inspecionar o item."></textarea></label>
        <label>Imagem (URL)<input name="imageUrl" type="url" placeholder="https://…"></label>
        <div class="form-grid">
          <label>Largura<input name="width" type="number" min="1" max="8" value="2"></label>
          <label>Altura<input name="height" type="number" min="1" max="8" value="2"></label>
          <label>Quantidade<input name="quantity" type="number" min="1" max="999" value="1"></label>
          <label>Ícone<input name="icon" maxlength="4" value="◆"></label>
        </div>
        <label class="check-label"><input name="allowRotation" type="checkbox" checked> Permitir rotação</label>
        <div class="dialog-actions"><button class="button secondary" value="cancel">Cancelar</button><button class="button primary" id="confirm-add" value="default">Adicionar item</button></div>
      </form>
    </dialog>
    <dialog id="settings-dialog" class="backpack-dialog">
      <form id="settings-form" method="dialog">
        <div class="dialog-heading"><div><span class="eyebrow">CONFIGURAÇÃO DO MESTRE</span><h2>Modelo e capacidade</h2></div><button class="icon-button" value="cancel" aria-label="Fechar">×</button></div>
        <label>Modelo da mochila<select name="containerStyle">
          <option value="adventurer" ${state.inventory.containerStyle === "adventurer" ? "selected" : ""}>Aventureiro</option>
          <option value="tactical" ${state.inventory.containerStyle === "tactical" ? "selected" : ""}>Tático</option>
          <option value="case" ${state.inventory.containerStyle === "case" ? "selected" : ""}>Maleta rígida</option>
        </select></label>
        <div class="form-grid">
          <label>Colunas<input name="gridWidth" type="number" min="4" max="16" value="${state.inventory.gridWidth}"></label>
          <label>Linhas<input name="gridHeight" type="number" min="4" max="16" value="${state.inventory.gridHeight}"></label>
        </div>
        <p class="dialog-hint">A grade só será alterada se todos os itens couberem na nova organização.</p>
        <div class="dialog-actions"><button class="button secondary" value="cancel">Cancelar</button><button class="button primary" id="confirm-settings" value="default">Salvar configuração</button></div>
      </form>
    </dialog>`;
}

export function mountInventoryApp(
  root: HTMLElement,
  getState: () => InventoryAppState,
  actions: InventoryAppActions
): () => void {
  let selectedItemId = "";
  let busy = false;

  const notify = (message: string): void => {
    const toast = root.querySelector<HTMLElement>("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("visible");
    window.setTimeout(() => toast.classList.remove("visible"), 2600);
  };

  const updateInventory = async (next: InventoryData): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      const state = getState();
      if (state.selectedPlayerId === state.ownPlayerId) {
        await actions.onSaveOwnInventory(next);
      } else if (state.role === "GM") {
        // Remote player metadata can only be written by that player's own client.
        // The command handler applies the small operation on the target client.
        notify("Enviando alteração ao jogador…");
      }
    } finally {
      busy = false;
    }
  };

  const render = (): void => {
    const state = getState();
    const { inventory } = state;
    const occupied = inventory.items.reduce((total, item) => {
      const footprint = getFootprint(item);
      return total + footprint.width * footprint.height;
    }, 0);
    const selected = inventory.items.find((item) => item.instanceId === selectedItemId);
    if (!selected) selectedItemId = "";

    root.innerHTML = `
      <main class="backpack-shell style-${inventory.containerStyle}">
        <header class="app-header">
          <div class="brand-lockup"><span class="brand-mark">B</span><div><span class="eyebrow">EQUIPAMENTO PESSOAL</span><h1>BACKPACK</h1></div></div>
          <div class="header-right">
            <span class="role-pill ${state.role === "GM" ? "gm" : ""}">${state.role === "GM" ? "MESTRE" : "JOGADOR"}</span>
            <button class="icon-button expand-button" data-action="expand" title="Abrir em tela cheia">⛶</button>
          </div>
        </header>
        ${state.role === "GM" ? `
          <section class="gm-toolbar">
            <div><span class="eyebrow">ADMINISTRAÇÃO</span><strong>Inventário do personagem</strong></div>
            <select id="player-select" aria-label="Selecionar jogador">${playerOptions(state)}</select>
            <button class="button secondary" data-action="settings">⚙ Configurar</button>
            <button class="button primary" data-action="add">＋ Adicionar item</button>
          </section>` : `
          <section class="player-toolbar"><div><span class="eyebrow">SEU EQUIPAMENTO</span><strong>${escapeHtml(state.selectedPlayerName)}</strong></div><span class="private-label">INVENTÁRIO PESSOAL</span></section>`}
        <section class="inventory-heading">
          <div><span class="eyebrow">MOCHILA · ${escapeHtml(STYLE_LABELS[inventory.containerStyle]).toUpperCase()}</span><h2>${escapeHtml(state.selectedPlayerName)}</h2></div>
          <div class="capacity"><strong>${inventory.items.length}</strong><span>OBJETOS</span><i></i><strong>${occupied}</strong><span>ESPAÇOS</span></div>
        </section>
        <section class="workbench">
          <div class="bag-stage">
            <div class="bag-hardware"><span></span><span></span><span></span></div>
            <div class="bag-inner">${gridMarkup(state, selectedItemId)}</div>
            <div class="bag-stitch stitch-a"></div><div class="bag-stitch stitch-b"></div>
          </div>
          <aside class="inspect-panel">
            <div class="inspect-topline"><span>INSPEÇÃO</span><span>ITEM ${selected ? "SELECIONADO" : "—"}</span></div>
            <div id="inspect-content">${selectedItemMarkup(state, selectedItemId)}</div>
            <div class="inspect-footer"><span>BACKPACK SYSTEM</span><span>V0.1</span></div>
          </aside>
        </section>
        <footer class="app-footer"><span><i></i> SINCRONIZADO COM A MESA</span><span>ESPAÇO UTILIZADO: ${Math.round((occupied / (inventory.gridWidth * inventory.gridHeight)) * 100)}%</span></footer>
        ${dialogsMarkup(state)}
        <div id="item-hover-card" class="item-hover-card" aria-hidden="true"></div>
        <div id="toast" role="status" aria-live="polite"></div>
      </main>`;
  };

  root.addEventListener("pointerover", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".inventory-item");
    const card = root.querySelector<HTMLElement>("#item-hover-card");
    if (!item || !card) return;
    card.innerHTML = `<strong>${escapeHtml(item.dataset.name)}</strong><p>${escapeHtml(item.dataset.description)}</p>`;
    const rect = item.getBoundingClientRect();
    const left = Math.max(10, Math.min(window.innerWidth - 220, rect.right + 10));
    const top = Math.max(10, Math.min(window.innerHeight - 130, rect.top));
    card.style.left = left + "px";
    card.style.top = top + "px";
    card.classList.add("visible");
    card.setAttribute("aria-hidden", "false");
  });

  root.addEventListener("pointerout", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".inventory-item");
    const next = event.relatedTarget as HTMLElement | null;
    if (!item || next?.closest(".inventory-item")) return;
    const card = root.querySelector<HTMLElement>("#item-hover-card");
    card?.classList.remove("visible");
    card?.setAttribute("aria-hidden", "true");
  });

  root.addEventListener("change", (event) => {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (target.id === "player-select") {
      selectedItemId = "";
      actions.onSelectPlayer(target.value);
      return;
    }
  });

  root.addEventListener("click", async (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-action], .inventory-item");
    if (!target) return;
    const state = getState();
    const action = target.dataset.action;
    const itemId = target.dataset.itemId;

    if (target.classList.contains("inventory-item")) {
      selectedItemId = itemId || "";
      render();
      return;
    }
    if (action === "expand") { actions.onExpand(); return; }
    if (action === "add") { root.querySelector<HTMLDialogElement>("#add-item-dialog")?.showModal(); return; }
    if (action === "settings") { root.querySelector<HTMLDialogElement>("#settings-dialog")?.showModal(); return; }
    if (!itemId) return;

    if (action === "rotate") {
      if (state.selectedPlayerId === state.ownPlayerId) {
        const next = rotateItem(state.inventory, itemId);
        if (next) await updateInventory(next); else notify("Não há espaço para girar este item.");
      } else {
        await actions.onAdminCommand(state.selectedPlayerId, { action: "rotate", instanceId: itemId });
      }
      render();
    }
    if (action === "remove" && state.role === "GM") {
      if (!window.confirm("Remover este item do inventário?")) return;
      if (state.selectedPlayerId === state.ownPlayerId) {
        await updateInventory({ ...state.inventory, items: state.inventory.items.filter((item) => item.instanceId !== itemId), updatedAt: Date.now() });
      } else {
        await actions.onAdminCommand(state.selectedPlayerId, { action: "remove", instanceId: itemId });
      }
      selectedItemId = "";
      render();
    }
  });

  root.addEventListener("dragstart", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(".inventory-item");
    if (!target) return;
    event.dataTransfer?.setData("text/backpack-item", target.dataset.itemId || "");
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  });

  root.addEventListener("dragover", (event) => {
    if ((event.target as HTMLElement).closest(".inventory-grid")) event.preventDefault();
  });

  root.addEventListener("drop", async (event) => {
    const board = (event.target as HTMLElement).closest<HTMLElement>(".inventory-grid");
    const itemId = event.dataTransfer?.getData("text/backpack-item");
    if (!board || !itemId) return;
    event.preventDefault();
    const state = getState();
    const rect = board.getBoundingClientRect();
    const x = Math.max(0, Math.min(state.inventory.gridWidth - 1, Math.floor((event.clientX - rect.left) / rect.width * state.inventory.gridWidth)));
    const y = Math.max(0, Math.min(state.inventory.gridHeight - 1, Math.floor((event.clientY - rect.top) / rect.height * state.inventory.gridHeight)));
    if (state.selectedPlayerId === state.ownPlayerId) {
      const next = moveItem(state.inventory, itemId, x, y);
      if (!next) { notify("Esse espaço está ocupado ou fora da mochila."); return; }
      await updateInventory(next);
    } else if (state.role === "GM") {
      await actions.onAdminCommand(state.selectedPlayerId, { action: "move", instanceId: itemId, x, y });
    }
    render();
  });

  root.addEventListener("submit", async (event) => {
    const form = event.target as HTMLFormElement;
    if (form.id === "add-item-form") {
      event.preventDefault();
      const state = getState();
      if (state.role !== "GM") return;
      const data = new FormData(form);
      const template: ItemTemplate = {
        name: String(data.get("name") || ""),
        description: String(data.get("description") || ""),
        imageUrl: String(data.get("imageUrl") || ""),
        width: Number(data.get("width") || 1),
        height: Number(data.get("height") || 1),
        quantity: Number(data.get("quantity") || 1),
        icon: String(data.get("icon") || "◆"),
        allowRotation: data.get("allowRotation") === "on"
      };
      const item = createItemInstance(template, crypto.randomUUID());
      if (state.selectedPlayerId === state.ownPlayerId) {
        const next = addItem(state.inventory, item);
        if (!next) { notify("Não há espaço livre para esse item."); return; }
        await updateInventory(next);
      } else {
        await actions.onAdminCommand(state.selectedPlayerId, { action: "add", item: template });
      }
      form.reset();
      root.querySelector<HTMLDialogElement>("#add-item-dialog")?.close();
      render();
    }
    if (form.id === "settings-form") {
      event.preventDefault();
      const state = getState();
      if (state.role !== "GM") return;
      const data = new FormData(form);
      const patch = {
        gridWidth: Number(data.get("gridWidth")),
        gridHeight: Number(data.get("gridHeight")),
        containerStyle: String(data.get("containerStyle")) as ContainerStyle
      };
      if (state.selectedPlayerId === state.ownPlayerId) {
        const next = updateInventorySettings(state.inventory, patch);
        if (!next) { notify("A nova grade não comporta os itens organizados."); return; }
        await updateInventory(next);
      } else {
        await actions.onAdminCommand(state.selectedPlayerId, { action: "settings", ...patch });
      }
      root.querySelector<HTMLDialogElement>("#settings-dialog")?.close();
      render();
    }
  });

  render();
  return render;
}
