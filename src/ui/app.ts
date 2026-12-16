import { addItem, canPlace, getFootprint, moveItem, rotateItem, updateInventorySettings, updateItem } from "../domain/grid";
import { createItemInstance, type ContainerStyle, type InventoryData, type InventoryItem, type ItemPatch, type ItemTemplate } from "../domain/model";

export type DirectoryEntry = { id: string; name: string; role: "GM" | "PLAYER" | "UNKNOWN"; online: boolean };

export type InventoryAppState = {
  role: "GM" | "PLAYER";
  ownPlayerId: string;
  selectedPlayerId: string;
  selectedPlayerName: string;
  directory: DirectoryEntry[];
  inventory: InventoryData;
  fullscreen: boolean;
};

export type InventoryAppActions = {
  onSelectPlayer: (playerId: string) => void;
  /** Applies the change immediately in the UI and persists it in the background. */
  onSaveInventory: (playerId: string, inventory: InventoryData) => void;
  /** Resolves with an error message, or null when the transfer worked. */
  onTransfer: (fromId: string, toId: string, itemId: string, quantity: number) => Promise<string | null>;
  onChooseImage: () => Promise<string | null>;
  onExpand: (playerId: string) => void;
  onCloseFullscreen: () => void;
};

type View = "home" | "item" | "settings";

const STYLE_LABELS: Record<ContainerStyle, string> = {
  adventurer: "Couro de campo",
  tactical: "Lona tática",
  case: "Maleta de aço"
};

const ZOOM_MIN = 1;
const ZOOM_MAX = 8;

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

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

function usedCells(inventory: InventoryData): number {
  return inventory.items.reduce((total, item) => {
    const footprint = getFootprint(item);
    return total + footprint.width * footprint.height;
  }, 0);
}

/* ---------- markup helpers ---------- */

function itemArt(item: InventoryItem, turning: boolean): string {
  const footprint = getFootprint(item);
  const image = safeImageUrl(item.imageUrl);
  // The art box keeps the item's own proportions; only the angle changes with rotation.
  const widthPct = item.rotated ? (item.width / footprint.width) * 100 : 100;
  const heightPct = item.rotated ? (item.height / footprint.height) * 100 : 100;
  const from = item.rotation === 0 ? 270 : item.rotation - 90;
  const turnVars = turning ? `--from:${from}deg;--to:${from + 90}deg;` : "";
  return `<span class="item-art ${turning ? "turning" : ""}" style="width:${widthPct}%;height:${heightPct}%;transform:translate(-50%,-50%) rotate(${item.rotation}deg);${turnVars}">${
    image ? `<img src="${escapeHtml(image)}" alt="" draggable="false">` : `<span class="item-glyph">${escapeHtml(item.icon)}</span>`
  }</span>`;
}

function itemMarkup(state: InventoryAppState, selectedItemId: string, turningId: string): string {
  const { inventory } = state;
  return inventory.items.map((item, index) => {
    const footprint = getFootprint(item);
    return `
      <button class="inventory-item ${selectedItemId === item.instanceId ? "selected" : ""}" draggable="true"
        data-item-id="${escapeHtml(item.instanceId)}" data-name="${escapeHtml(item.name)}"
        data-description="${escapeHtml(item.description || "Sem descrição.")}" aria-label="${escapeHtml(item.name)}"
        style="--n:${index};left:${(item.x / inventory.gridWidth) * 100}%;top:${(item.y / inventory.gridHeight) * 100}%;width:${(footprint.width / inventory.gridWidth) * 100}%;height:${(footprint.height / inventory.gridHeight) * 100}%">
        ${itemArt(item, turningId === item.instanceId)}
        ${item.quantity > 1 ? `<span class="item-quantity">${item.quantity}</span>` : ""}
      </button>`;
  }).join("");
}

function gridMarkup(state: InventoryAppState, selectedItemId: string, turningId: string): string {
  const { gridWidth, gridHeight } = state.inventory;
  const cells = Array.from({ length: gridWidth * gridHeight }, () => `<i class="grid-cell"></i>`).join("");
  return `
    <div class="inventory-grid" id="inventory-grid" style="--grid-cols:${gridWidth};--grid-rows:${gridHeight}">
      <div class="grid-cells" aria-hidden="true">${cells}</div>
      <div class="drop-hint" id="drop-hint" aria-hidden="true"></div>
      <div class="grid-items">${itemMarkup(state, selectedItemId, turningId)}</div>
    </div>`;
}

function destinationOptions(state: InventoryAppState): string {
  return state.directory
    .filter((entry) => entry.id !== state.selectedPlayerId)
    .map((entry) => `<option value="${escapeHtml(entry.id)}">${escapeHtml(entry.name)}${entry.role === "GM" ? " (Mestre)" : ""}${entry.online ? "" : " · offline"}</option>`)
    .join("");
}

function transferMarkup(state: InventoryAppState, item: InventoryItem): string {
  const options = destinationOptions(state);
  if (!options) return `<p class="muted-note">Nenhum outro inventário disponível para receber o item.</p>`;
  return `
    <div class="transfer-row" data-item-id="${escapeHtml(item.instanceId)}">
      <select data-role="transfer-target" aria-label="Inventário de destino">${options}</select>
      ${item.quantity > 1 ? `<input data-role="transfer-qty" type="number" min="1" max="${item.quantity}" value="${item.quantity}" aria-label="Quantidade">` : ""}
      <button class="button primary" data-action="do-transfer" data-item-id="${escapeHtml(item.instanceId)}">Enviar</button>
    </div>`;
}

function zoomTools(withOpen: boolean): string {
  return `
    <div class="zoom-tools">
      <button class="tool-button" data-action="zoom-out" aria-label="Diminuir zoom">−</button>
      <span class="zoom-readout">100%</span>
      <button class="tool-button" data-action="zoom-in" aria-label="Aumentar zoom">+</button>
      <button class="tool-button wide" data-action="zoom-reset">Ajustar</button>
      ${withOpen ? `<button class="tool-button wide strong" data-action="open-lightbox">Ampliar</button>` : ""}
    </div>`;
}

function inspectMarkup(state: InventoryAppState, item: InventoryItem | undefined, confirmRemoveId: string): string {
  if (!item) {
    return `<div class="inspect-empty"><div class="inspect-reticle"></div><strong>Selecione um item</strong><p>Clique em um objeto da mochila para examiná-lo.</p></div>`;
  }
  const footprint = getFootprint(item);
  const image = safeImageUrl(item.imageUrl);
  const gm = state.role === "GM";
  return `
    <header class="inspect-head"><h2>${escapeHtml(item.name)}</h2>${item.quantity > 1 ? `<span class="item-count">×${item.quantity}</span>` : ""}</header>
    <div class="inspect-stage">
      <div class="zoom-viewport" data-zoom="inline">
        <div class="zoom-layer">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(item.name)}" draggable="false">` : `<span class="inspect-glyph">${escapeHtml(item.icon)}</span>`}</div>
      </div>
      ${zoomTools(true)}
    </div>
    <p class="inspect-description">${escapeHtml(item.description || "Sem descrição cadastrada.")}</p>
    <dl class="inspect-meta"><dt>Espaço</dt><dd>${item.width} × ${item.height}</dd><dt>Ocupa</dt><dd>${footprint.width} × ${footprint.height}</dd><dt>Giro</dt><dd>${item.rotation}°</dd></dl>
    <div class="inspect-actions">
      <button class="button primary" data-action="rotate" data-item-id="${escapeHtml(item.instanceId)}" ${item.allowRotation ? "" : "disabled"}>↻ Girar 90°</button>
      ${gm ? `<button class="button danger ${confirmRemoveId === item.instanceId ? "armed" : ""}" data-action="remove" data-item-id="${escapeHtml(item.instanceId)}">${confirmRemoveId === item.instanceId ? "Confirmar remoção" : "Remover"}</button>` : ""}
    </div>
    ${gm ? `<div class="inspect-transfer"><span class="mini-label">Passar para outro inventário</span>${transferMarkup(state, item)}</div>` : ""}`;
}

function lightboxMarkup(item: InventoryItem): string {
  const image = safeImageUrl(item.imageUrl);
  return `
    <div class="lightbox" data-action="lightbox-backdrop">
      <div class="lightbox-bar">
        <strong>${escapeHtml(item.name)}</strong>
        ${zoomTools(false)}
        <button class="tool-button wide" data-action="close-lightbox">Fechar</button>
      </div>
      <div class="zoom-viewport lightbox-view" data-zoom="lightbox">
        <div class="zoom-layer">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(item.name)}" draggable="false">` : `<span class="inspect-glyph big">${escapeHtml(item.icon)}</span>`}</div>
      </div>
      <p class="lightbox-hint">Role para aproximar · arraste para mover · Esc para fechar</p>
    </div>`;
}

function fullscreenMarkup(
  state: InventoryAppState, selected: InventoryItem | undefined, selectedItemId: string,
  turningId: string, intro: boolean, lightbox: boolean, confirmRemoveId: string
): string {
  return `
    <main class="bp-shell style-${state.inventory.containerStyle} ${intro ? "intro" : ""}">
      <div class="bp-vignette"></div>
      <button class="close-fs" data-action="close-fullscreen" title="Fechar mochila (Esc)" aria-label="Fechar mochila">×</button>
      <div class="bp-layout">
        <section class="bag-stage">
          <div class="bag-frame">
            <span class="rivet r1"></span><span class="rivet r2"></span><span class="rivet r3"></span><span class="rivet r4"></span>
            <div class="bag-inner">${gridMarkup(state, selectedItemId, turningId)}</div>
            ${intro ? `<div class="bag-lid"><span class="lid-strap"></span><span class="lid-buckle"></span></div>` : ""}
          </div>
        </section>
        <aside class="inspect-panel">${inspectMarkup(state, selected, confirmRemoveId)}</aside>
      </div>
      ${lightbox && selected ? lightboxMarkup(selected) : ""}
      <div id="item-hover-card" class="item-hover-card" aria-hidden="true"></div>
      <div id="toast" role="status" aria-live="polite"></div>
    </main>`;
}

function directoryOptions(state: InventoryAppState): string {
  return state.directory.map((entry) => {
    const tag = entry.id === state.ownPlayerId ? "você" : entry.role === "GM" ? "Mestre" : entry.online ? "online" : "offline";
    return `<option value="${escapeHtml(entry.id)}" ${entry.id === state.selectedPlayerId ? "selected" : ""}>${escapeHtml(entry.name)} · ${tag}</option>`;
  }).join("");
}

function itemFormMarkup(item?: InventoryItem): string {
  const editing = Boolean(item);
  const image = item ? safeImageUrl(item.imageUrl) : "";
  return `
    <form id="item-form" class="stack">
      <h2 class="page-title">${editing ? "Editar item" : "Novo item"}</h2>
      <label>Nome<input name="name" maxlength="100" required value="${escapeHtml(item?.name || "")}" placeholder="Ex.: Spray de primeiros socorros"></label>
      <label>Descrição<textarea name="description" rows="3" maxlength="2000" placeholder="Texto mostrado na inspeção.">${escapeHtml(item?.description || "")}</textarea></label>
      <label>Imagem</label>
      <div class="image-source-row">
        <input name="imageUrl" type="url" value="${escapeHtml(item?.imageUrl || "")}" placeholder="https://…">
        <button type="button" class="button" data-action="choose-image">Biblioteca</button>
      </div>
      <div class="image-preview" id="image-preview">${image ? `<img src="${escapeHtml(image)}" alt="Prévia">` : `<span>Sem imagem</span>`}</div>
      <div class="form-grid">
        <label>Largura<input name="width" type="number" min="1" max="16" value="${item?.width ?? 2}"></label>
        <label>Altura<input name="height" type="number" min="1" max="16" value="${item?.height ?? 2}"></label>
        <label>Qtd.<input name="quantity" type="number" min="1" max="999" value="${item?.quantity ?? 1}"></label>
      </div>
      <label class="check-label"><input name="allowRotation" type="checkbox" ${item?.allowRotation === false ? "" : "checked"}> Permitir rotação</label>
      <div class="form-actions">
        <button type="button" class="button" data-action="back">Cancelar</button>
        <button class="button primary" type="submit">${editing ? "Salvar alterações" : "Adicionar à mochila"}</button>
      </div>
    </form>`;
}

function settingsFormMarkup(state: InventoryAppState): string {
  const { inventory } = state;
  const option = (value: ContainerStyle): string =>
    `<option value="${value}" ${inventory.containerStyle === value ? "selected" : ""}>${STYLE_LABELS[value]}</option>`;
  return `
    <form id="settings-form" class="stack">
      <h2 class="page-title">Configurar mochila de ${escapeHtml(state.selectedPlayerName)}</h2>
      <label>Modelo<select name="containerStyle">${option("adventurer")}${option("tactical")}${option("case")}</select></label>
      <div class="form-grid two">
        <label>Colunas<input name="gridWidth" type="number" min="4" max="16" value="${inventory.gridWidth}"></label>
        <label>Linhas<input name="gridHeight" type="number" min="4" max="16" value="${inventory.gridHeight}"></label>
      </div>
      <p class="muted-note">A grade só muda se todos os itens continuarem cabendo.</p>
      <div class="form-actions">
        <button type="button" class="button" data-action="back">Cancelar</button>
        <button class="button primary" type="submit">Salvar</button>
      </div>
    </form>`;
}

function itemRowMarkup(state: InventoryAppState, item: InventoryItem, transferId: string, confirmRemoveId: string): string {
  const image = safeImageUrl(item.imageUrl);
  return `
    <li class="item-row">
      <div class="row-main">
        <span class="row-thumb">${image ? `<img src="${escapeHtml(image)}" alt="">` : escapeHtml(item.icon)}</span>
        <span class="row-text"><strong>${escapeHtml(item.name)}</strong><small>${item.width}×${item.height}${item.quantity > 1 ? ` · ×${item.quantity}` : ""}</small></span>
      </div>
      <div class="row-actions">
        <button class="button small" data-action="edit-item" data-item-id="${escapeHtml(item.instanceId)}">Editar</button>
        <button class="button small" data-action="toggle-transfer" data-item-id="${escapeHtml(item.instanceId)}">Enviar</button>
        <button class="button small danger ${confirmRemoveId === item.instanceId ? "armed" : ""}" data-action="remove" data-item-id="${escapeHtml(item.instanceId)}">${confirmRemoveId === item.instanceId ? "Confirmar" : "Remover"}</button>
      </div>
      ${transferId === item.instanceId ? transferMarkup(state, item) : ""}
    </li>`;
}

function popoverMarkup(
  state: InventoryAppState, view: View, editing: InventoryItem | undefined, transferId: string, confirmRemoveId: string
): string {
  const { inventory } = state;
  const total = inventory.gridWidth * inventory.gridHeight;
  const used = usedCells(inventory);
  const gm = state.role === "GM";
  let body = "";
  if (view === "item") body = itemFormMarkup(editing);
  else if (view === "settings") body = settingsFormMarkup(state);
  else {
    body = `
      ${gm ? `<label class="field-label" for="player-select">Mochila acessada</label>
      <select id="player-select" aria-label="Selecionar mochila">${directoryOptions(state)}</select>` : `<p class="player-name">${escapeHtml(state.selectedPlayerName)}</p>`}
      <div class="summary">
        <div class="summary-numbers"><b>${inventory.items.length}</b> objetos <span>·</span> <b>${used}</b>/${total} espaços</div>
        <div class="meter"><i style="width:${total ? Math.round((used / total) * 100) : 0}%"></i></div>
      </div>
      <button class="button primary big" data-action="open-backpack">Abrir mochila</button>
      ${gm ? `<div class="two-buttons"><button class="button" data-action="add-item">Adicionar item</button><button class="button" data-action="settings">Configurar</button></div>
      <ul class="item-list">${inventory.items.length
        ? inventory.items.map((item) => itemRowMarkup(state, item, transferId, confirmRemoveId)).join("")
        : `<li class="empty-list">Mochila vazia. Adicione o primeiro item.</li>`}</ul>` : ""}`;
  }
  return `
    <main class="panel style-${inventory.containerStyle}">
      <header class="panel-head">
        <span class="brand-mark">B</span><h1>Backpack</h1>
        ${view !== "home" ? `<button class="button small back-link" data-action="back">← Voltar</button>` : `<span class="role-chip">${gm ? "Mestre" : "Jogador"}</span>`}
      </header>
      <div class="panel-body">${body}</div>
      <div id="toast" role="status" aria-live="polite"></div>
    </main>`;
}

/* ---------- controller ---------- */

export function mountInventoryApp(
  root: HTMLElement,
  getState: () => InventoryAppState,
  actions: InventoryAppActions
): () => void {
  let selectedItemId = "";
  let view: View = "home";
  let editingItemId = "";
  let transferItemId = "";
  let confirmRemoveId = "";
  let confirmTimer = 0;
  let turningId = "";
  let turningTimer = 0;
  let lightbox = false;
  let introPending = true;
  let lastSignature = "";
  let lastView: View | "fullscreen" = "home";
  let drag: { itemId: string; offX: number; offY: number } | null = null;
  const zoom = { scale: 1, x: 0, y: 0 };
  let panning: { pointerId: number; startX: number; startY: number; originX: number; originY: number } | null = null;

  const notify = (message: string): void => {
    const toast = root.querySelector<HTMLElement>("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("visible");
    window.setTimeout(() => toast.classList.remove("visible"), 2800);
  };

  const resetZoom = (): void => { zoom.scale = 1; zoom.x = 0; zoom.y = 0; };

  const applyZoom = (): void => {
    root.querySelectorAll<HTMLElement>(".zoom-viewport").forEach((viewport) => {
      const rect = viewport.getBoundingClientRect();
      const maxX = (rect.width * (zoom.scale - 1)) / 2;
      const maxY = (rect.height * (zoom.scale - 1)) / 2;
      zoom.x = clamp(zoom.x, -maxX, maxX);
      zoom.y = clamp(zoom.y, -maxY, maxY);
      const layer = viewport.querySelector<HTMLElement>(".zoom-layer");
      if (layer) layer.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
      viewport.classList.toggle("zoomed", zoom.scale > 1.001);
    });
    root.querySelectorAll<HTMLElement>(".zoom-readout").forEach((node) => { node.textContent = `${Math.round(zoom.scale * 100)}%`; });
  };

  const setScale = (next: number): void => {
    zoom.scale = clamp(next, ZOOM_MIN, ZOOM_MAX);
    if (zoom.scale === 1) { zoom.x = 0; zoom.y = 0; }
    applyZoom();
  };

  const render = (force = false): void => {
    const state = getState();
    const inventory = state.inventory;
    const selected = inventory.items.find((item) => item.instanceId === selectedItemId);
    if (!selected) { selectedItemId = ""; lightbox = false; }
    const editing = inventory.items.find((item) => item.instanceId === editingItemId);
    const mode: View | "fullscreen" = state.fullscreen ? "fullscreen" : view;

    // Do not wipe a form the person is typing in because of an external update.
    if (!force && !state.fullscreen && view !== "home" && lastView === view) return;

    const signature = JSON.stringify([
      mode, state.inventory, state.selectedPlayerId, state.selectedPlayerName, state.directory,
      selectedItemId, editingItemId, transferItemId, confirmRemoveId, turningId, lightbox, state.role
    ]);
    if (!force && signature === lastSignature) return;
    lastSignature = signature;
    lastView = mode === "fullscreen" ? "home" : view;

    if (state.fullscreen) {
      root.innerHTML = fullscreenMarkup(state, selected, selectedItemId, turningId, introPending, lightbox, confirmRemoveId);
      introPending = false;
      applyZoom();
    } else {
      root.innerHTML = popoverMarkup(state, view, editing, transferItemId, confirmRemoveId);
    }
  };

  const go = (next: View): void => { view = next; render(true); };
  const commit = (next: InventoryData): void => {
    actions.onSaveInventory(getState().selectedPlayerId, next);
  };

  const armRemove = (itemId: string): boolean => {
    if (confirmRemoveId === itemId) { confirmRemoveId = ""; window.clearTimeout(confirmTimer); return true; }
    confirmRemoveId = itemId;
    window.clearTimeout(confirmTimer);
    confirmTimer = window.setTimeout(() => { confirmRemoveId = ""; render(); }, 3200);
    render(true);
    return false;
  };

  const doRotate = (itemId: string): void => {
    const state = getState();
    const next = rotateItem(state.inventory, itemId);
    if (!next) { notify("Sem espaço livre para girar esse item."); return; }
    turningId = itemId;
    window.clearTimeout(turningTimer);
    turningTimer = window.setTimeout(() => { turningId = ""; }, 420);
    commit(next);
  };

  /* hover card */
  root.addEventListener("pointerover", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".inventory-item");
    const card = root.querySelector<HTMLElement>("#item-hover-card");
    if (!item || !card || drag) return;
    card.innerHTML = `<strong>${escapeHtml(item.dataset.name)}</strong><p>${escapeHtml(item.dataset.description)}</p>`;
    const rect = item.getBoundingClientRect();
    card.style.left = Math.max(10, Math.min(window.innerWidth - 230, rect.right + 10)) + "px";
    card.style.top = Math.max(10, Math.min(window.innerHeight - 140, rect.top)) + "px";
    card.classList.add("visible");
  });
  root.addEventListener("pointerout", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".inventory-item");
    const next = (event as PointerEvent).relatedTarget as HTMLElement | null;
    if (!item || next?.closest(".inventory-item")) return;
    root.querySelector<HTMLElement>("#item-hover-card")?.classList.remove("visible");
  });

  root.addEventListener("change", (event) => {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (target.id === "player-select") {
      selectedItemId = ""; transferItemId = ""; view = "home";
      actions.onSelectPlayer(target.value);
    }
    if (target.name === "imageUrl" && target.closest("#item-form")) {
      const preview = root.querySelector<HTMLElement>("#image-preview");
      const url = safeImageUrl(target.value);
      if (preview) preview.innerHTML = url ? `<img src="${escapeHtml(url)}" alt="Prévia">` : "<span>Sem imagem</span>";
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
      resetZoom();
      render(true);
      return;
    }
    switch (action) {
      case "open-backpack": actions.onExpand(state.selectedPlayerId); return;
      case "close-fullscreen": actions.onCloseFullscreen(); return;
      case "add-item": editingItemId = ""; go("item"); return;
      case "edit-item": if (state.role === "GM" && itemId) { editingItemId = itemId; go("item"); } return;
      case "settings": go("settings"); return;
      case "back": editingItemId = ""; go("home"); return;
      case "toggle-transfer": transferItemId = transferItemId === itemId ? "" : itemId || ""; render(true); return;
      case "zoom-in": setScale(zoom.scale * 1.35); return;
      case "zoom-out": setScale(zoom.scale / 1.35); return;
      case "zoom-reset": resetZoom(); applyZoom(); return;
      case "open-lightbox": lightbox = true; resetZoom(); render(true); return;
      case "close-lightbox": lightbox = false; resetZoom(); render(true); return;
      case "lightbox-backdrop":
        if (event.target === target) { lightbox = false; resetZoom(); render(true); }
        return;
      case "choose-image": {
        try {
          const url = await actions.onChooseImage();
          if (!url) return;
          const input = root.querySelector<HTMLInputElement>('#item-form [name="imageUrl"]');
          if (input) { input.value = url; input.dispatchEvent(new Event("change", { bubbles: true })); }
        } catch {
          notify("Não foi possível abrir a biblioteca de imagens do Owlbear.");
        }
        return;
      }
      case "rotate": if (itemId) doRotate(itemId); return;
      case "remove": {
        if (state.role !== "GM" || !itemId) return;
        if (!armRemove(itemId)) return;
        commit({ ...state.inventory, items: state.inventory.items.filter((item) => item.instanceId !== itemId), updatedAt: Date.now() });
        if (selectedItemId === itemId) selectedItemId = "";
        return;
      }
      case "do-transfer": {
        if (state.role !== "GM" || !itemId) return;
        const row = target.closest<HTMLElement>(".transfer-row");
        const destination = row?.querySelector<HTMLSelectElement>('[data-role="transfer-target"]')?.value;
        const quantity = Number(row?.querySelector<HTMLInputElement>('[data-role="transfer-qty"]')?.value || 0);
        if (!destination) return;
        const failure = await actions.onTransfer(state.selectedPlayerId, destination, itemId, quantity);
        if (failure) { notify(failure); return; }
        transferItemId = "";
        if (!getState().inventory.items.some((item) => item.instanceId === itemId)) selectedItemId = "";
        notify("Item enviado.");
        render(true);
        return;
      }
    }
  });

  /* keyboard */
  window.addEventListener("keydown", (event) => {
    const state = getState();
    const typing = (event.target as HTMLElement | null)?.closest("input, textarea, select");
    if (!state.fullscreen || typing) return;
    if (event.key === "Escape") {
      if (lightbox) { lightbox = false; resetZoom(); render(true); } else actions.onCloseFullscreen();
    } else if ((event.key === "r" || event.key === "R") && selectedItemId) {
      doRotate(selectedItemId);
    }
  });

  /* zoom: wheel and drag-to-pan on any viewport */
  root.addEventListener("wheel", (event) => {
    if (!(event.target as HTMLElement).closest(".zoom-viewport")) return;
    event.preventDefault();
    setScale(zoom.scale * Math.exp(-event.deltaY * 0.002));
  }, { passive: false });

  root.addEventListener("pointerdown", (event) => {
    const viewport = (event.target as HTMLElement).closest<HTMLElement>(".zoom-viewport");
    if (!viewport || zoom.scale <= 1.001) return;
    panning = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: zoom.x, originY: zoom.y };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("panning");
  });
  root.addEventListener("pointermove", (event) => {
    if (!panning || event.pointerId !== panning.pointerId) return;
    zoom.x = panning.originX + (event.clientX - panning.startX);
    zoom.y = panning.originY + (event.clientY - panning.startY);
    applyZoom();
  });
  const stopPanning = (event: PointerEvent): void => {
    if (!panning || event.pointerId !== panning.pointerId) return;
    panning = null;
    root.querySelectorAll(".zoom-viewport.panning").forEach((node) => node.classList.remove("panning"));
  };
  root.addEventListener("pointerup", stopPanning);
  root.addEventListener("pointercancel", stopPanning);

  /* drag and drop inside the grid */
  const cellFromPoint = (grid: HTMLElement, clientX: number, clientY: number, inventory: InventoryData): { x: number; y: number } => {
    const rect = grid.getBoundingClientRect();
    return {
      x: Math.floor(((clientX - rect.left) / rect.width) * inventory.gridWidth),
      y: Math.floor(((clientY - rect.top) / rect.height) * inventory.gridHeight)
    };
  };

  root.addEventListener("dragstart", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(".inventory-item");
    const grid = root.querySelector<HTMLElement>("#inventory-grid");
    if (!target || !grid) return;
    const state = getState();
    const item = state.inventory.items.find((entry) => entry.instanceId === target.dataset.itemId);
    if (!item) return;
    const cell = cellFromPoint(grid, event.clientX, event.clientY, state.inventory);
    drag = { itemId: item.instanceId, offX: clamp(cell.x - item.x, 0, 15), offY: clamp(cell.y - item.y, 0, 15) };
    event.dataTransfer?.setData("text/backpack-item", item.instanceId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    root.querySelector<HTMLElement>("#item-hover-card")?.classList.remove("visible");
  });

  root.addEventListener("dragover", (event) => {
    const grid = (event.target as HTMLElement).closest<HTMLElement>("#inventory-grid");
    if (!grid || !drag) return;
    event.preventDefault();
    const state = getState();
    const item = state.inventory.items.find((entry) => entry.instanceId === drag!.itemId);
    const hint = root.querySelector<HTMLElement>("#drop-hint");
    if (!item || !hint) return;
    const cell = cellFromPoint(grid, event.clientX, event.clientY, state.inventory);
    const x = cell.x - drag.offX;
    const y = cell.y - drag.offY;
    const footprint = getFootprint(item);
    hint.style.cssText = `display:block;left:${(x / state.inventory.gridWidth) * 100}%;top:${(y / state.inventory.gridHeight) * 100}%;width:${(footprint.width / state.inventory.gridWidth) * 100}%;height:${(footprint.height / state.inventory.gridHeight) * 100}%`;
    hint.classList.toggle("invalid", !canPlace(state.inventory, item, x, y));
  });

  root.addEventListener("dragend", () => {
    drag = null;
    const hint = root.querySelector<HTMLElement>("#drop-hint");
    if (hint) hint.style.display = "none";
  });

  root.addEventListener("drop", (event) => {
    const grid = (event.target as HTMLElement).closest<HTMLElement>("#inventory-grid");
    if (!grid || !drag) return;
    event.preventDefault();
    const state = getState();
    const cell = cellFromPoint(grid, event.clientX, event.clientY, state.inventory);
    const itemId = drag.itemId;
    const x = cell.x - drag.offX;
    const y = cell.y - drag.offY;
    drag = null;
    const hint = root.querySelector<HTMLElement>("#drop-hint");
    if (hint) hint.style.display = "none";
    const next = moveItem(state.inventory, itemId, x, y);
    if (!next) { notify("Esse espaço está ocupado ou fora da mochila."); return; }
    commit(next);
  });

  /* forms */
  root.addEventListener("submit", (event) => {
    const form = event.target as HTMLFormElement;
    const state = getState();
    if (state.role !== "GM") return;

    if (form.id === "item-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const name = String(data.get("name") || "").trim();
      if (!name) { notify("Informe o nome do item."); return; }
      const patch: ItemPatch = {
        name,
        description: String(data.get("description") || ""),
        imageUrl: safeImageUrl(String(data.get("imageUrl") || "")),
        width: clamp(Number(data.get("width") || 1), 1, 16),
        height: clamp(Number(data.get("height") || 1), 1, 16),
        quantity: clamp(Number(data.get("quantity") || 1), 1, 999),
        allowRotation: data.get("allowRotation") === "on"
      };
      if (editingItemId) {
        const next = updateItem(state.inventory, editingItemId, patch);
        if (!next) { notify("As novas dimensões não cabem na mochila."); return; }
        commit(next);
      } else {
        const template: ItemTemplate = { ...patch };
        const next = addItem(state.inventory, createItemInstance(template, crypto.randomUUID()));
        if (!next) { notify("Não há espaço livre para esse item."); return; }
        commit(next);
      }
      editingItemId = "";
      go("home");
      return;
    }

    if (form.id === "settings-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const next = updateInventorySettings(state.inventory, {
        gridWidth: clamp(Number(data.get("gridWidth")), 4, 16),
        gridHeight: clamp(Number(data.get("gridHeight")), 4, 16),
        containerStyle: String(data.get("containerStyle")) as ContainerStyle
      });
      if (!next) { notify("A nova grade não comporta os itens organizados."); return; }
      commit(next);
      go("home");
    }
  });

  render(true);
  return () => render();
}
