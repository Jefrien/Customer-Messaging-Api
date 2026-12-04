import type { Prisma } from '../../generated/prisma/client.ts';

export type AgentMenuProductKind = 'cake' | 'regular' | 'instant';

export interface AgentMenuProduct {
  code: string;
  category: string;
  name: string;
  price: number;
  kind: AgentMenuProductKind;
  enabled: boolean;
  chocolateBreadAllowed: boolean;
  mediaUrls?: string[];
  metaProductRetailerId?: string | null;
}

export const defaultAgentMenu: AgentMenuProduct[] = [
  { code: 'cake_round_2', category: 'Pasteles redondos', name: 'Pastel redondo · 2 porciones', price: 35, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_round_3_4', category: 'Pasteles redondos', name: 'Pastel redondo · 3–4 porciones', price: 55, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_round_4_5', category: 'Pasteles redondos', name: 'Pastel redondo · 4–5 porciones', price: 65, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_round_6_8', category: 'Pasteles redondos', name: 'Pastel redondo · 6–8 porciones', price: 90, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_round_8_12', category: 'Pasteles redondos', name: 'Pastel redondo · 8–12 porciones', price: 130, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_round_12_16', category: 'Pasteles redondos', name: 'Pastel redondo · 12–16 porciones', price: 150, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_round_16_25', category: 'Pasteles redondos', name: 'Pastel redondo · 16–25 porciones', price: 200, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_3_4', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 3–4 porciones', price: 60, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_4_5', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 4–5 porciones', price: 75, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_6_8', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 6–8 porciones', price: 110, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_8_12', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 8–12 porciones', price: 150, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_12_16', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 12–16 porciones', price: 180, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_25_35', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 25–35 porciones', price: 290, kind: 'cake', enabled: true, chocolateBreadAllowed: true },
  { code: 'cake_square_35_45', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 35–45 porciones', price: 390, kind: 'cake', enabled: true, chocolateBreadAllowed: false },
  { code: 'cake_square_50_100', category: 'Pasteles cuadrados / planchas', name: 'Pastel cuadrado · 50–100 porciones', price: 500, kind: 'cake', enabled: true, chocolateBreadAllowed: false },
  { code: 'three_milks_slice', category: 'Postres y repostería', name: 'Porción de tres leches', price: 15, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'brownie', category: 'Postres y repostería', name: 'Brownie', price: 15, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'cheesecake_slice', category: 'Postres y repostería', name: 'Pay de queso', price: 20, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'chocolate_cake_slice', category: 'Postres y repostería', name: 'Porción de pastel de chocolate', price: 20, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'chocoflan', category: 'Postres y repostería', name: 'Chocoflan', price: 20, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'red_velvet_slice', category: 'Postres y repostería', name: 'Porción de red velvet', price: 20, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'filled_cupcake', category: 'Postres y repostería', name: 'Cupcake relleno', price: 10, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'cremosita', category: 'Postres y repostería', name: 'Cremosita', price: 10, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'ham_cheese_croissant', category: 'Postres y repostería', name: 'Croissant de jamón y queso', price: 10, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'cinnamon_roll', category: 'Postres y repostería', name: 'Rol de canela', price: 7, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'filled_donut', category: 'Postres y repostería', name: 'Dona rellena', price: 7, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'alfajores_8', category: 'Postres y repostería', name: 'Alfajores de dulce de leche (8 unidades)', price: 15, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'strawberry_cream_7oz', category: 'Fresas con crema', name: 'Fresas con crema · 7 oz', price: 15, kind: 'instant', enabled: true, chocolateBreadAllowed: false },
  { code: 'strawberry_cream_9oz', category: 'Fresas con crema', name: 'Fresas con crema · 9 oz', price: 20, kind: 'instant', enabled: false, chocolateBreadAllowed: false },
  { code: 'strawberry_cream_12oz', category: 'Fresas con crema', name: 'Fresas con crema · 12 oz', price: 25, kind: 'instant', enabled: true, chocolateBreadAllowed: false },
  { code: 'strawberry_cream_16oz', category: 'Fresas con crema', name: 'Fresas con crema · 16 oz', price: 30, kind: 'instant', enabled: true, chocolateBreadAllowed: false },
  { code: 'coffee', category: 'Bebidas', name: 'Café', price: 5, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'coffee_milk', category: 'Bebidas', name: 'Café con leche o cremora', price: 7, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'smoothie', category: 'Bebidas', name: 'Licuado', price: 15, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
  { code: 'milkshake', category: 'Bebidas', name: 'Malteada', price: 20, kind: 'instant', enabled: true, chocolateBreadAllowed: false },
  { code: 'frappe', category: 'Bebidas', name: 'Frappé', price: 25, kind: 'instant', enabled: true, chocolateBreadAllowed: false },
  { code: 'cola_can', category: 'Bebidas', name: 'Coca-Cola en lata', price: 6, kind: 'regular', enabled: true, chocolateBreadAllowed: false },
];

export const defaultAgentMenuCategories = [...new Set(defaultAgentMenu.map((product) => product.category))];

export function menuFromJson(value: Prisma.JsonValue | null | undefined): AgentMenuProduct[] {
  if (value === null || value === undefined) return validateAgentMenu(defaultAgentMenu);
  return validateAgentMenu(value);
}

export function menuCategoriesFromJson(value: Prisma.JsonValue | null | undefined, products: readonly AgentMenuProduct[]) {
  if (value === null || value === undefined) return [...new Set(products.map((product) => product.category))];
  return validateAgentMenuCategories(value, products);
}

export function validateAgentMenuCategories(value: unknown, products: readonly AgentMenuProduct[]) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) {
    throw new Error('Debe haber entre 1 y 50 categorías');
  }
  const categories = new Set<string>();
  for (const category of value) {
    if (typeof category !== 'string' || !category.trim() || category.length > 80 || categories.has(category.trim().toLocaleLowerCase())) {
      throw new Error('Las categorías deben tener nombres únicos de hasta 80 caracteres');
    }
    categories.add(category.trim().toLocaleLowerCase());
  }
  if (products.some((product) => !categories.has(product.category.trim().toLocaleLowerCase()))) {
    throw new Error('Cada producto debe pertenecer a una categoría existente');
  }
  return value as string[];
}

export function validateAgentMenu(value: unknown, categories?: readonly string[]): AgentMenuProduct[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) {
    throw new Error('El menú debe tener entre 1 y 200 productos');
  }
  const codes = new Set<string>();
  const metaRetailerIds = new Set<string>();
  let hasEnabledProduct = false;
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new Error('Un producto del menú no es válido');
    const product = item as Record<string, unknown>;
    if (typeof product.code !== 'string' || !/^[a-z0-9_]{2,64}$/.test(product.code) || codes.has(product.code)) {
      throw new Error('Cada producto debe tener un código único en minúsculas');
    }
    codes.add(product.code);
    if (typeof product.category !== 'string' || !product.category.trim() || product.category !== product.category.trim() || product.category.length > 80) {
      throw new Error('Cada producto necesita una categoría');
    }
    if (categories && !categories.some((category) => category.trim().toLocaleLowerCase() === String(product.category).trim().toLocaleLowerCase())) {
      throw new Error('Cada producto debe pertenecer a una categoría existente');
    }
    if (typeof product.name !== 'string' || !product.name.trim() || product.name.length > 160) {
      throw new Error('Cada producto necesita un nombre');
    }
    if (!Number.isSafeInteger(product.price) || (product.price as number) < 0 || (product.price as number) > 1_000_000) {
      throw new Error('El precio debe ser un número entero de Q0 a Q1,000,000');
    }
    if (!['cake', 'regular', 'instant'].includes(String(product.kind)) || typeof product.enabled !== 'boolean' ||
        typeof product.chocolateBreadAllowed !== 'boolean') {
      throw new Error('La categoría operativa del producto no es válida');
    }
    if (product.metaProductRetailerId !== undefined && product.metaProductRetailerId !== null &&
        (typeof product.metaProductRetailerId !== 'string' || !product.metaProductRetailerId.trim() || product.metaProductRetailerId.length > 100)) {
      throw new Error('El identificador del producto en Meta no es válido');
    }
    if (typeof product.metaProductRetailerId === 'string') {
      if (metaRetailerIds.has(product.metaProductRetailerId)) throw new Error('Un producto de Meta no puede vincularse a varios productos del CRM');
      metaRetailerIds.add(product.metaProductRetailerId);
    }
    const mediaUrls = product.mediaUrls ?? [];
    if (!Array.isArray(mediaUrls) || mediaUrls.length > 8 || mediaUrls.some((url) => {
      if (typeof url !== 'string' || url.length > 2048) return true;
      try { return new URL(url).protocol !== 'https:'; } catch { return true; }
    })) throw new Error('Cada producto admite hasta 8 imágenes con URL HTTPS válida');
    hasEnabledProduct ||= product.enabled;
  }
  if (!hasEnabledProduct) throw new Error('Debe haber al menos un producto disponible en el menú');
  return value.map((item) => ({ ...(item as AgentMenuProduct), mediaUrls: (item as AgentMenuProduct).mediaUrls ?? [], metaProductRetailerId: (item as AgentMenuProduct).metaProductRetailerId ?? null }));
}

export function formatAgentMenu(products: readonly AgentMenuProduct[]) {
  const groups = new Map<string, AgentMenuProduct[]>();
  for (const product of products.filter((item) => item.enabled)) {
    groups.set(product.category, [...(groups.get(product.category) ?? []), product]);
  }
  const available = [...groups].map(([category, items]) =>
    `${category}:\n${items.map((item) => `- ${item.name}: Q${item.price} [${item.code}]${item.mediaUrls?.length ? ' [con foto(s)]' : ''}`).join('\n')}`,
  ).join('\n\n');
  const unavailable = products.filter((item) => !item.enabled);
  return unavailable.length
    ? `${available}\n\nNo ofrecer (marcados no disponibles): ${unavailable.map((item) => item.name).join(', ')}.`
    : available;
}
