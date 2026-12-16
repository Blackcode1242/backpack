import { addItem, moveItem, rotateItem, getFootprint, updateInventorySettings, updateItem } from "../domain/grid";
import { createItemInstance, type ContainerStyle, type InventoryData, type InventoryItem, type ItemPatch, type ItemTemplate } from "../domain/model";
import type { AdminCommand, PartyMember } from "../obr/integration";

export type InventoryAppState = {
  role: "GM" | "PLAYER";
  ownPlayerId: string;
  selectedPlayerId: string;
  selectedPlayerName: string;
  players: PartyMember[];
  inventory: InventoryData;
  fullscreen: boolean;
};

export type InventoryAppActions = {
  onSelectPlayer: (playerId: string) => void;
  onSaveOwnInventory: (inventory: InventoryData) => Promise<void>;
  onAdminCommand: (playerId: string, command: AdminCommand) => Promise<void>;
  onChooseImage: () => Promise<string | null>;
  onExpand: (playerId: string) => void;
  onCloseFullscreen: () => void;
};

let rotatingItemId = "";
let rotationAnimation: "turn-cw" | "turn-ccw" = "turn-cw";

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
    return `<div class="inspect-empty"><strong>Nenhum item selecionado</strong></div>`;
  }
  const footprint = getFootprint(item);
  const image = safeImageUrl(item.imageUrl);
  return `
    <div class="inspect-art">${image ? `<img src="${escapeHtml(image)}" alt="">` : `<span>${escapeHtml(item.icon)}</span>`}</div>
    <div class="inspect-heading"><div><span class="eyebrow">OBJETO</span><h2>${escapeHtml(item.name)}</h2></div><span class="item-count">×${item.quantity}</span></div>
    <p class="inspect-description">${escapeHtml(item.description || "Sem descrição cadastrada.")}</p>
    <div class="inspect-meta"><span>ESPAÇO</span><b>${footprint.width} × ${footprint.height}</b><span>POSIÇÃO</span><b>${item.rotated ? "Girado" : "Original"}</b></div>
    <div class="inspect-actions">
      <button class="button secondary" data-action="rotate" data-item-id="${escapeHtml(item.instanceId)}" ${item.allowRotation ? "" : "disabled"}>↻ Girar</button>
      ${state.role === "GM" ? `
        <button class="button secondary" data-action="edit-item" data-item-id="${escapeHtml(item.instanceId)}">Editar</button>
        <button class="button danger" data-action="remove" data-item-id="${escapeHtml(item.instanceId)}">Remover</button>` : ""}
    </div>`;
}

function itemMarkup(state: InventoryAppState, selectedItemId: string): string {
  const { inventory } = state;
  return inventory.items.map((item) => {
    const footprint = getFootprint(item);
    const selected = selectedItemId === item.instanceId;
    const image = safeImageUrl(item.imageUrl);
    return `
      <button class="inventory-item ${selected ? "selected" : ""} ${item.rotated ? "rotated" : ""} ${rotatingItemId === item.instanceId ? rotationAnimation : ""}" draggable="true"
        data-item-id="${escapeHtml(item.instanceId)}" data-name="${escapeHtml(item.name)}"
        data-description="${escapeHtml(item.description || "Sem descrição.")}"
        aria-label="${escapeHtml(item.name)}"
        style="left:${(item.x / inventory.gridWidth) * 100}%;top:${(item.y / inventory.gridHeight) * 100}%;width:${(footprint.width / inventory.gridWidth) * 100}%;height:${(footprint.height / inventory.gridHeight) * 100}%">
        ${image ? `<img src="${escapeHtml(image)}" alt="" draggable="false">` : `<span class="item-glyph">${escapeHtml(item.icon)}</span>`}
        ${item.quantity > 1 ? `<span class="item-quantity">${item.quantity}</span>` : ""}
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
      <div class="inventory-grid" style="--grid-cols:${state.inventory.gridWidth};--grid-rows:${state.inventory.gridHeight}">
        <div class="grid-cells">${cells}</div>
        <div class="grid-items">${itemMarkup(state, selectedItemId)}</div>
      </div>
    </div>`;
}

function playerOptions(state: InventoryAppState): string {
  return state.players.map((player) => {
    const label = player.name || (player.id === state.ownPlayerId ? state.selectedPlayerName : `Jogador ${player.id.slice(0, 7)}`);
    const role = player.role === "GM" ? "MESTRE" : "JOGADOR";
    return `<option value="${escapeHtml(player.id)}" ${player.id === state.selectedPlayerId ? "selected" : ""}>${escapeHtml(label)} · ${role}</option>`;
  }).join("");
}

function itemDialogMarkup(item?: InventoryItem): string {
  const editing = Boolean(item);
  return `
    <dialog id="item-dialog" class="backpack-dialog">
      <form id="item-form">
        <div class="dialog-heading">
          <div><span class="eyebrow">${editing ? "ALTERAR OBJETO" : "NOVO OBJETO"}</span><h2>${editing ? "Editar item" : "Adicionar à mochila"}</h2></div>
          <button type="button" class="icon-button" data-action="close-item-dialog" aria-label="Fechar">×</button>
        </div>
        <label>Nome do item<input name="name" maxlength="100" required value="${escapeHtml(item?.name || "")}" placeholder="Ex.: Kit de primeiros socorros"></label>
        <label>Descrição<textarea name="description" rows="3" maxlength="2000" placeholder="Descrição exibida ao inspecionar o objeto.">${escapeHtml(item?.description || "")}</textarea></label>
        <label>Imagem do item</label>
        <div class="image-source-row">
          <input name="imageUrl" type="url" value="${escapeHtml(item?.imageUrl || "")}" placeholder="Cole uma URL de imagem https://">
          <button type="button" class="button secondary" data-action="choose-image">Biblioteca Owlbear</button>
        </div>
        <div class="image-preview" id="image-preview">${item?.imageUrl ? `<img src="${escapeHtml(safeImageUrl(item.imageUrl))}" alt="Prévia do item">` : `<span>PRÉVIA DA IMAGEM</span>`}</div>
        <div class="form-grid">
          <label>Largura<input name="width" type="number" min="1" max="16" value="${item?.width ?? 2}"></label>
          <label>Altura<input name="height" type="number" min="1" max="16" value="${item?.height ?? 2}"></label>
          <label>Quantidade<input name="quantity" type="number" min="1" max="999" value="${item?.quantity ?? 1}"></label>
          <label>Ícone<input name="icon" maxlength="4" value="${escapeHtml(item?.icon || "◆")}"></label>
        </div>
        <label class="check-label"><input name="allowRotation" type="checkbox" ${item?.allowRotation === false ? "" : "checked"}> Permitir rotação</label>
        <div class="dialog-actions"><button class="button primary" type="submit">${editing ? "Salvar alterações" : "Adicionar item"}</button></div>
      </form>
    </dialog>`;
}

function dialogsMarkup(state: InventoryAppState, editingItem?: InventoryItem): string {
  if (state.role !== "GM") return "";
  return `
    ${itemDialogMarkup(editingItem)}
    <dialog id="settings-dialog" class="backpack-dialog">
      <form id="settings-form">
        <div class="dialog-heading"><div><span class="eyebrow">CONFIGURAÇÃO DO MESTRE</span><h2>Modelo e capacidade</h2></div><button type="button" class="icon-button" data-action="close-settings-dialog" aria-label="Fechar">×</button></div>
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
        <div class="dialog-actions"><button class="button primary" type="submit">Salvar configuração</button></div>
      </form>
    </dialog>`;
}

export function mountInventoryApp(
  root: HTMLElement,
  getState: () => InventoryAppState,
  actions: InventoryAppActions
): () => void {
  let selectedItemId = "";
  let editingItemId: string | null = null;
  let busy = false;
  let fullscreenAnimationPending = true;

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
      }
    } finally {
      busy = false;
    }
  };

  const render = (): void => {
    const state = getState();
    const { inventory } = state;
    if (state.role === "GM" && !state.fullscreen) {
      root.innerHTML = `
        <main class="backpack-shell control-panel style-${inventory.containerStyle}">
          <header class="app-header">
            <div class="brand-lockup"><span class="brand-mark">B</span><div><h1>BACKPACK</h1></div></div>
            <span class="role-pill gm">MESTRE</span>
          </header>
          <section class="control-content">
            <label class="control-label" for="player-select">Inventário</label>
            <select id="player-select" aria-label="Selecionar jogador">${playerOptions(state)}</select>
            <div class="control-actions">
              <button class="button secondary" data-action="settings">Configurar</button>
              <button class="button primary" data-action="open-backpack">Abrir mochila <span aria-hidden="true">↗</span></button>
            </div>
          </section>
          ${dialogsMarkup(state)}
          <div id="toast" role="status" aria-live="polite"></div>
        </main>`;
      return;
    }
    const occupied = inventory.items.reduce((total, item) => {
      const footprint = getFootprint(item);
      return total + footprint.width * footprint.height;
    }, 0);
    const selected = inventory.items.find((item) => item.instanceId === selectedItemId);
    if (!selected) selectedItemId = "";

    root.innerHTML = `
      <main class="backpack-shell ${state.fullscreen && fullscreenAnimationPending ? "fullscreen-mode" : ""} style-${inventory.containerStyle}">
        <div class="bag-leather-grain" aria-hidden="true"></div>
        <header class="app-header">
          <div class="brand-lockup"><span class="brand-mark">B</span><div><h1>BACKPACK</h1></div></div>
          <div class="header-right">
            <span class="role-pill ${state.role === "GM" ? "gm" : ""}">${state.role === "GM" ? "MESTRE" : "JOGADOR"}</span>
            ${state.fullscreen
              ? `<button class="icon-button close-fullscreen" data-action="close-fullscreen" title="Fechar tela cheia" aria-label="Fechar tela cheia">×</button>`
              : `<button class="icon-button expand-button" data-action="expand" title="Abrir em tela cheia" aria-label="Abrir em tela cheia">⛶</button>`}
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
            <div class="inspect-topline"><span>INSPEÇÃO</span></div>
            <div id="inspect-content">${selectedItemMarkup(state, selectedItemId)}</div>
            
          </aside>
        </section>
        ${dialogsMarkup(state, inventory.items.find((item) => item.instanceId === editingItemId))}
        <div id="item-hover-card" class="item-hover-card" aria-hidden="true"></div>
        <div id="toast" role="status" aria-live="polite"></div>
      </main>`;
    fullscreenAnimationPending = false;
    rotatingItemId = "";
  };

  const fillItemForm = (item?: InventoryItem): void => {
    editingItemId = item?.instanceId || null;
    render();
    const form = root.querySelector<HTMLFormElement>("#item-form");
    if (!form) return;
    const title = form.querySelector(".eyebrow");
    const heading = form.querySelector("h2");
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (title) title.textContent = item ? "ALTERAR OBJETO" : "NOVO OBJETO";
    if (heading) heading.textContent = item ? "Editar item" : "Adicionar à mochila";
    if (submit) submit.textContent = item ? "Salvar alterações" : "Adicionar item";
    const dialog = root.querySelector<HTMLDialogElement>("#item-dialog");
    dialog?.showModal();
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
    }
    if (target.name === "imageUrl" && target.closest("#item-form")) {
      const preview = root.querySelector<HTMLElement>("#image-preview");
      const url = safeImageUrl(target.value);
      if (preview) preview.innerHTML = url ? `<img src="${escapeHtml(url)}" alt="Prévia do item">` : "<span>PRÉVIA DA IMAGEM</span>";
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
    if (action === "expand" || action === "open-backpack") { actions.onExpand(state.selectedPlayerId); return; }
    if (action === "close-fullscreen") { actions.onCloseFullscreen(); return; }
    if (action === "add") { fillItemForm(); return; }
    if (action === "edit-item") {
      const item = state.inventory.items.find((entry) => entry.instanceId === itemId);
      if (item && state.role === "GM") fillItemForm(item);
      return;
    }
    if (action === "choose-image") {
      try {
        const url = await actions.onChooseImage();
        if (!url) return;
        const input = root.querySelector<HTMLInputElement>('#item-form [name="imageUrl"]');
        if (input) {
          input.value = url;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
      } catch {
        notify("Não foi possível abrir a biblioteca de imagens do Owlbear.");
      }
      return;
    }
    if (action === "close-item-dialog" || action === "close-settings-dialog") {
      const id = action === "close-item-dialog" ? "#item-dialog" : "#settings-dialog";
      root.querySelector<HTMLDialogElement>(id)?.close();
      editingItemId = null;
      return;
    }
    if (action === "settings") { root.querySelector<HTMLDialogElement>("#settings-dialog")?.showModal(); return; }
    if (!itemId) return;

    if (action === "rotate") {
      const rotatingItem = state.inventory.items.find((entry) => entry.instanceId === itemId);
      rotatingItemId = itemId;
      rotationAnimation = rotatingItem?.rotated ? "turn-ccw" : "turn-cw";
      if (state.selectedPlayerId === state.ownPlayerId) {
        const next = rotateItem(state.inventory, itemId);
        if (next) {
          // Saving the local inventory already triggers a render in the host callback.
          // Avoid rendering a second time, which would immediately remove the animation class.
          await updateInventory(next);
        } else {
          notify("Não foi possível girar: não há espaço livre para o item.");
          render();
        }
      } else if (state.role === "GM") {
        await actions.onAdminCommand(state.selectedPlayerId, { action: "rotate", instanceId: itemId });
        render();
      }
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
    if (form.id === "item-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const state = getState();
      if (state.role !== "GM") return;
      const data = new FormData(form);
      const name = String(data.get("name") || "").trim();
      if (!name) { notify("Informe o nome do item."); return; }
      const patch: ItemPatch = {
        name,
        description: String(data.get("description") || ""),
        imageUrl: safeImageUrl(String(data.get("imageUrl") || "")),
        width: Math.max(1, Math.min(16, Number(data.get("width") || 1))),
        height: Math.max(1, Math.min(16, Number(data.get("height") || 1))),
        quantity: Math.max(1, Math.min(999, Number(data.get("quantity") || 1))),
        icon: String(data.get("icon") || "◆").slice(0, 12),
        allowRotation: data.get("allowRotation") === "on"
      };

      if (editingItemId) {
        if (state.selectedPlayerId === state.ownPlayerId) {
          const next = updateItem(state.inventory, editingItemId, patch);
          if (!next) { notify("As novas dimensões não cabem na mochila."); return; }
          await updateInventory(next);
        } else {
          await actions.onAdminCommand(state.selectedPlayerId, { action: "update", instanceId: editingItemId, patch });
        }
      } else {
        const template: ItemTemplate = {
          name: patch.name,
          description: patch.description,
          imageUrl: patch.imageUrl,
          width: patch.width,
          height: patch.height,
          quantity: patch.quantity,
          icon: patch.icon,
          allowRotation: patch.allowRotation
        };
        if (state.selectedPlayerId === state.ownPlayerId) {
          const newItem = createItemInstance(template, crypto.randomUUID());
          const next = addItem(state.inventory, newItem);
          if (!next) { notify("Não há espaço livre para esse item."); return; }
          await updateInventory(next);
        } else {
          await actions.onAdminCommand(state.selectedPlayerId, { action: "add", item: template });
        }
      }
      root.querySelector<HTMLDialogElement>("#item-dialog")?.close();
      editingItemId = null;
      selectedItemId = editingItemId || selectedItemId;
      render();
    }

    if (form.id === "settings-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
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
