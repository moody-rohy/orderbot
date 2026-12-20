import type {
  Category,
  Menu,
  MenuItem,
  MenuOption,
  OptionGroup,
  Order,
  OrderStatus,
  TenantSettings,
} from "@/core/domain";
import { myStartOfDay } from "@/core/time";

export const DEMO_TENANT_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_SLUG = "mamak-corner-bukit-jalil";
export const DEMO_PASSWORD = "demo1234";

export const demoSettings: TenantSettings = {
  businessName: "Mamak Corner @ Bukit Jalil",
  welcomeEn: "Selamat datang! Order your teh tarik and roti canai here — fresh, fast, 24 hours. 🫖",
  welcomeMs: "Selamat datang! Pesan teh tarik dan roti canai anda di sini — panas, cepat, 24 jam. 🫖",
  welcomeZh: "欢迎光临！在这里点拉茶和印度煎饼：新鲜、快速、24 小时营业。🫖",
  openingHours: "Including public holidays.",
  weeklyHours: null,
  closedDates: [],
  ordersPaused: false,
  pausedMessageEn: "",
  pausedMessageMs: "",
  pausedMessageZh: "",
  location: "Jalan Jalil Perkasa 1, Bukit Jalil, 57000 Kuala Lumpur (5 min walk from APU)",
  mapsUrl: "https://maps.google.com/?q=Bukit+Jalil+Kuala+Lumpur",
  paymentMethods: "DuitNow QR · Touch 'n Go eWallet · Cash",
  duitnowQrImageUrl: "/demo-duitnow-qr.svg",
  requirePaymentProof: false,
  whatsappNumber: "",
  cancelWindowMinutes: 5,
  queueMinutesPerOrder: 2,
  dailySummary: true,
  preOrders: false,
  promoCodes: [],
  deliveryZones: [],
  loyalty: null,
  busyLimit: 0,
  minOrderCents: 0,
  freeDeliveryAboveCents: 0,
  privacyUrl: "",
  shopPhone: "",
  retentionDays: 365,
  languages: ["en", "ms"],
  pickupMinutes: 15,
  deliveryMinutes: 35,
  deliveryEnabled: true,
  deliveryFeeCents: 400,
  googleSheetId: "",
};

const id = (prefix: string, n: number) => `00000000-0000-4000-8000-${prefix}${String(n).padStart(8, "0")}`;

const CATEGORY_DATA: Array<[string, string, Array<[string, string, number, boolean?]>]> = [
  ["Drinks", "Minuman", [
    ["Teh Tarik", "Teh Tarik", 250],
    ["Pulled Coffee", "Kopi Tarik", 280],
    ["Black Coffee", "Kopi O", 200],
    ["Iced Milo", "Milo Ais", 350],
    ["Iced Lime Tea", "Teh O Ais Limau", 300],
    ["Rose Milk (Bandung)", "Sirap Bandung", 300],
  ]],
  ["Roti", "Roti", [
    ["Roti Canai", "Roti Canai", 150],
    ["Egg Roti", "Roti Telur", 280],
    ["Onion Roti", "Roti Bawang", 250],
    ["Butter Roti (Planta)", "Roti Planta", 280],
    ["Roti Tissue", "Roti Tisu", 450],
  ]],
  ["Rice", "Nasi", [
    ["Nasi Lemak (Plain)", "Nasi Lemak Biasa", 350],
    ["Nasi Lemak Fried Chicken", "Nasi Lemak Ayam Goreng", 890],
    ["Village Fried Rice", "Nasi Goreng Kampung", 800],
    ["Nasi Kandar Chicken", "Nasi Kandar Ayam", 1050, true],
  ]],
  ["Noodles", "Mee", [
    ["Fried Maggi", "Maggi Goreng", 650],
    ["Mamak Fried Noodles", "Mee Goreng Mamak", 700],
    ["Fried Kuey Teow", "Kuey Teow Goreng", 750],
  ]],
  ["Snacks", "Snek", [
    ["Chicken Murtabak", "Murtabak Ayam", 900],
    ["Banana Fritters", "Pisang Goreng", 300],
    ["Samosa (3 pcs)", "Samosa (3 biji)", 400],
  ]],
];

/**
 * Option groups for demo items, by English item name:
 * [group EN, group MS, min, max, options as [EN, MS, price delta in sen]].
 */
const OPTION_DATA: Record<string, Array<[string, string, number, number, Array<[string, string, number]>]>> = {
  "Teh Tarik": [
    ["Temperature", "Suhu", 1, 1, [["Hot", "Panas", 0], ["Ice", "Ais", 50]]],
    ["Sugar", "Gula", 1, 1, [["Normal", "Biasa", 0], ["Less sweet", "Kurang manis", 0], ["No sugar", "Kosong", 0]]],
  ],
  "Roti Canai": [
    ["Add-ons", "Tambahan", 0, 2, [["Extra egg", "Tambah telur", 150], ["Extra onion", "Tambah bawang", 50]]],
  ],
};

export function demoMenu(tenantId = DEMO_TENANT_ID): Menu {
  const categories: Category[] = [];
  const items: MenuItem[] = [];
  const optionGroups: OptionGroup[] = [];
  const options: MenuOption[] = [];
  let groupNo = 1;
  let optionNo = 1;
  let itemNo = 1;
  CATEGORY_DATA.forEach(([nameEn, nameMs, catItems], ci) => {
    const categoryId = id("0001", ci + 1);
    categories.push({ id: categoryId, tenantId, nameEn, nameMs, sortOrder: ci, hidden: false });
    catItems.forEach(([en, ms, price, soldOut], ii) => {
      const itemId = id("0002", itemNo++);
      (OPTION_DATA[en] ?? []).forEach(([gEn, gMs, min, max, opts], gi) => {
        const groupId = id("0003", groupNo++);
        optionGroups.push({ id: groupId, tenantId, itemId, nameEn: gEn, nameMs: gMs, min, max, sortOrder: gi });
        opts.forEach(([oEn, oMs, delta], oi) => {
          options.push({
            id: id("0004", optionNo++),
            tenantId,
            groupId,
            nameEn: oEn,
            nameMs: oMs,
            priceDeltaCents: delta,
            soldOut: false,
            sortOrder: oi,
          });
        });
      });
      items.push({
        id: itemId,
        tenantId,
        categoryId,
        nameEn: en,
        nameMs: ms,
        priceCents: price,
        soldOut: Boolean(soldOut),
        hidden: false,
        sortOrder: ii,
      });
    });
  });
  return { categories, items, optionGroups, options };
}

/** Small deterministic PRNG so seeded stats look the same on every machine. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["Ahmad", "Siti", "Raj", "Mei Ling", "Hafiz", "Priya", "Daniel", "Aisyah", "Kumar", "Wei Jie", "Nurul", "Arjun", "Farah", "Jason"];
const ADDRESSES = [
  "Block C, Arena Green Apartments, Bukit Jalil",
  "The Rainz Condo, Jalan Jalil Perkasa 7, Bukit Jalil",
  "Endah Parade, Sri Petaling",
  "Technology Park Malaysia, Bukit Jalil",
  "Residensi Platinum Teratai, Bukit Jalil",
];

/** ~60 orders spread over the last 7 days (Malaysia time), relative to `now`. */
export function demoOrders(now: Date = new Date(), tenantId = DEMO_TENANT_ID): { orders: Order[]; lastOrderNumber: number } {
  const rand = mulberry32(20261201);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const { items } = demoMenu(tenantId);
  // Popular items get picked more often, so the "top 5" chart has a clear story.
  const weighted = items.flatMap((i) => (["Teh Tarik", "Roti Canai", "Nasi Lemak (Plain)", "Fried Maggi", "Iced Milo"].includes(i.nameEn) ? [i, i, i, i] : [i]));
  const perDay = [7, 8, 9, 8, 9, 9, 10]; // oldest → today, total 60

  const drafts: Array<Omit<Order, "orderNumber">> = [];
  perDay.forEach((count, idx) => {
    const daysAgo = 6 - idx;
    const dayStart = myStartOfDay(now, daysAgo).getTime();
    for (let n = 0; n < count; n++) {
      // 7am–11pm MYT, and never in the future for today's orders.
      let created = dayStart + (7 + rand() * 16) * 3600_000;
      // Today's orders must be in the past but still today (keeps "orders today" meaningful).
      const latest = now.getTime() - 2 * 60_000;
      if (created > latest) created = dayStart + rand() * Math.max(0, latest - dayStart);
      const lineCount = 1 + Math.floor(rand() * 3);
      const lines = new Map<string, Order["lines"][number]>();
      for (let l = 0; l < lineCount; l++) {
        const item = pick(weighted.filter((i) => !i.soldOut));
        const existing = lines.get(item.id);
        if (existing) existing.qty++;
        else lines.set(item.id, { itemId: item.id, nameEn: item.nameEn, nameMs: item.nameMs, unitPriceCents: item.priceCents, qty: 1 + Math.floor(rand() * 2) });
      }
      const delivery = rand() < 0.3;
      const subtotal = [...lines.values()].reduce((s, l) => s + l.qty * l.unitPriceCents, 0);
      const fee = delivery ? demoSettings.deliveryFeeCents : 0;
      const createdAt = new Date(created);
      drafts.push({
        id: crypto.randomUUID(),
        tenantId,
        channel: pick(["telegram", "telegram", "whatsapp", "web"] as const),
        chatId: `seed-${Math.floor(rand() * 1e9)}`,
        lang: rand() < 0.5 ? "en" : "ms",
        customerName: pick(NAMES),
        customerPhone: `01${Math.floor(rand() * 9) + 1}${String(Math.floor(rand() * 1e7)).padStart(7, "0")}`,
        fulfilment: delivery ? "delivery" : "pickup",
        address: delivery ? pick(ADDRESSES) : null,
        lines: [...lines.values()],
        subtotalCents: subtotal,
        deliveryFeeCents: fee,
        totalCents: subtotal + fee,
        status: rand() < 0.06 ? "cancelled" : "completed",
        estimatedReadyAt: new Date(created + (delivery ? 35 : 15) * 60_000).toISOString(),
        createdAt: createdAt.toISOString(),
        updatedAt: new Date(created + 20 * 60_000).toISOString(),
      });
    }
  });

  drafts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // The newest few are still in progress so the live board isn't empty.
  const live: OrderStatus[] = ["ready", "preparing", "new"];
  live.forEach((status, i) => {
    const d = drafts[drafts.length - live.length + i];
    d.status = status;
    d.updatedAt = d.createdAt;
    d.channel = "web"; // status changes on seeded orders shouldn't try to message fake Telegram chats
  });

  const orders = drafts.map((d, i) => ({ ...d, orderNumber: 1001 + i }));
  return { orders, lastOrderNumber: 1000 + orders.length };
}

/** A minimal starter menu for brand-new clients; they edit it in the dashboard. */
export function starterMenu(tenantId: string): Menu {
  const drinks = crypto.randomUUID();
  const food = crypto.randomUUID();
  const item = (categoryId: string, nameEn: string, nameMs: string, priceCents: number, sortOrder: number): MenuItem => ({
    id: crypto.randomUUID(), tenantId, categoryId, nameEn, nameMs, priceCents, soldOut: false, hidden: false, sortOrder,
  });
  return {
    categories: [
      { id: drinks, tenantId, nameEn: "Drinks", nameMs: "Minuman", sortOrder: 0, hidden: false },
      { id: food, tenantId, nameEn: "Food", nameMs: "Makanan", sortOrder: 1, hidden: false },
    ],
    items: [
      item(drinks, "Teh Tarik", "Teh Tarik", 250, 0),
      item(drinks, "Iced Lemon Tea", "Teh O Ais Limau", 300, 1),
      item(food, "Nasi Lemak", "Nasi Lemak", 500, 0),
      item(food, "Mee Goreng", "Mee Goreng", 700, 1),
    ],
    optionGroups: [],
    options: [],
  };
}

export function defaultSettings(businessName: string): TenantSettings {
  return {
    businessName,
    welcomeEn: `Welcome to ${businessName}! Tap the buttons below to order.`,
    welcomeMs: `Selamat datang ke ${businessName}! Tekan butang di bawah untuk memesan.`,
    welcomeZh: "",
    openingHours: "",
    // Starter hours the owner edits in Settings; matches the old "Mon–Sun, 8 AM – 10 PM" text.
    weeklyHours: Array.from({ length: 7 }, () => [{ open: "08:00", close: "22:00" }]),
    closedDates: [],
    ordersPaused: false,
    pausedMessageEn: "",
    pausedMessageMs: "",
    pausedMessageZh: "",
    location: "Kuala Lumpur",
    mapsUrl: "",
    paymentMethods: "DuitNow QR · Touch 'n Go eWallet · Cash",
    duitnowQrImageUrl: "",
    requirePaymentProof: false,
    whatsappNumber: "",
    cancelWindowMinutes: 5,
    queueMinutesPerOrder: 2,
    dailySummary: true,
    preOrders: false,
    promoCodes: [],
    deliveryZones: [],
    loyalty: null,
    busyLimit: 0,
    minOrderCents: 0,
    freeDeliveryAboveCents: 0,
    privacyUrl: "",
  shopPhone: "",
    retentionDays: 365,
    languages: ["en", "ms"],
    pickupMinutes: 15,
    deliveryMinutes: 40,
    deliveryEnabled: true,
    deliveryFeeCents: 500,
    googleSheetId: "",
  };
}
