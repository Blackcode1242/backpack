export type ContainerStyle = "adventurer" | "tactical" | "case";

export type InventoryItem = {
  instanceId: string;
  sourceItemId: string;
  name: string;
  description: string;
  imageUrl: string;
  icon: string;
  width: number;
  height: number;
  x: number;
  y: number;
  /** Derived from `rotation`: true when the item is turned 90° or 270°. */
  rotated: boolean;
  /** Orientation in degrees (0, 90, 180 or 270). Every click on rotate adds 90. */
  rotation: number;
  quantity: number;
  allowRotation: boolean;
};

export type ItemPatch = Partial<Pick<InventoryItem,
  "name" | "description" | "imageUrl" | "icon" | "width" | "height" | "quantity" | "allowRotation"
>>;

export type InventoryData = {
  schemaVersion: 1;
  gridWidth: number;
  gridHeight: number;
  containerStyle: ContainerStyle;
  items: InventoryItem[];
  updatedAt: number;
};

export type ItemTemplate = {
  id?: string;
  name?: string;
  nome?: string;
  description?: string;
  descricao?: string;
  imageUrl?: string;
  img?: string;
  icon?: string;
  icone?: string;
  width?: number;
  height?: number;
  inventoryWidth?: number;
  inventoryHeight?: number;
  allowRotation?: boolean;
  rotatable?: boolean;
  quantity?: number;
  qtd?: number;
};

export const DEFAULT_GRID_WIDTH = 8;
export const DEFAULT_GRID_HEIGHT = 8;

export function createEmptyInventory(): InventoryData {
  return {
    schemaVersion: 1,
    gridWidth: DEFAULT_GRID_WIDTH,
    gridHeight: DEFAULT_GRID_HEIGHT,
    containerStyle: "adventurer",
    items: [],
    updatedAt: Date.now()
  };
}

function boundedInteger(value: unknown, fallback: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(1, Math.min(maximum, Math.floor(parsed))) : fallback;
}

export function normalizeRotation(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return (((Math.round(parsed / 90) * 90) % 360) + 360) % 360;
}

function safeText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

/** The item bank stores rich descriptions as sanitized HTML; Backpack keeps plain text. */
function descriptionAsText(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/<br\\s*\\/?\\s*>/gi, "\\n")
    .replace(/<\\/(?:p|div|li)\\s*>/gi, "\\n")
    .replace(/<(?:p|div|li)\\b[^>]*>/gi, "")
    .replace(/<\\/?(?:b|strong|i|em|span)\\b[^>]*>/gi, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\\da-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\\r\\n?/g, "\\n")
    .replace(/[ \\t]+\\n/g, "\\n")
    .replace(/\\n{3,}/g, "\\n\\n")
    .trim();
  return safeText(text, 2000);
}

export function normalizeInventory(value: unknown): InventoryData {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const gridWidth = boundedInteger(raw.gridWidth, DEFAULT_GRID_WIDTH, 16);
  const gridHeight = boundedInteger(raw.gridHeight, DEFAULT_GRID_HEIGHT, 16);
  const style = raw.containerStyle;
  const containerStyle: ContainerStyle =
    style === "tactical" || style === "case" || style === "adventurer" ? style : "adventurer";

  const sourceItems = Array.isArray(raw.items) ? raw.items : [];
  const items: InventoryItem[] = sourceItems.slice(0, 160).flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const width = boundedInteger(item.width, 1, 16);
    const height = boundedInteger(item.height, 1, 16);
    const rotation = normalizeRotation(item.rotation !== undefined ? item.rotation : item.rotated ? 90 : 0);
    const rotated = rotation % 180 !== 0;
    const effectiveWidth = rotated ? height : width;
    const effectiveHeight = rotated ? width : height;
    const x = Math.max(0, Math.min(gridWidth - effectiveWidth, Math.floor(Number(item.x) || 0)));
    const y = Math.max(0, Math.min(gridHeight - effectiveHeight, Math.floor(Number(item.y) || 0)));
    return [{
      instanceId: safeText(item.instanceId, 100) || `legacy-${index}-${Date.now()}`,
      sourceItemId: safeText(item.sourceItemId, 120),
      name: safeText(item.name, 100) || "Item sem nome",
      description: safeText(item.description, 2000),
      imageUrl: safeText(item.imageUrl, 2000),
      icon: safeText(item.icon, 12) || "◆",
      width,
      height,
      x,
      y,
      rotated,
      rotation,
      quantity: boundedInteger(item.quantity, 1, 999),
      allowRotation: item.allowRotation !== false
    }];
  });

  return {
    schemaVersion: 1,
    gridWidth,
    gridHeight,
    containerStyle,
    items,
    updatedAt: Number(raw.updatedAt) || Date.now()
  };
}

export function createItemInstance(template: ItemTemplate, instanceId: string): InventoryItem {
  const imageUrl = template.imageUrl || template.img || "";
  return {
    instanceId,
    sourceItemId: template.id || "",
    name: safeText(template.name || template.nome, 100) || "Novo item",
    description: descriptionAsText(template.description || template.descricao),
    imageUrl: safeText(imageUrl, 2000),
    icon: safeText(template.icon || template.icone, 12) || "◆",
    width: boundedInteger(template.width ?? template.inventoryWidth, 1, 16),
    height: boundedInteger(template.height ?? template.inventoryHeight, 1, 16),
    x: 0,
    y: 0,
    rotated: false,
    rotation: 0,
    quantity: boundedInteger(template.quantity ?? template.qtd, 1, 999),
    allowRotation: template.allowRotation !== false && template.rotatable !== false
  };
}
