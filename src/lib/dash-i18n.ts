import type { OrderStatus, PaymentStatus } from "@/core/domain";
import { MS_PHRASES } from "./dash-phrases-ms";

/**
 * Owner dashboard language. Separate from the customer languages (src/core/engine/i18n.ts):
 * the dashboard has its own words, and each owner or staff member picks their own.
 */
export const DASH_LANGS = ["en", "ms"] as const;
export type DashLang = (typeof DASH_LANGS)[number];
export const DASH_LANG_COOKIE = "orderbot_dash_lang";

export function isDashLang(value: unknown): value is DashLang {
  return typeof value === "string" && (DASH_LANGS as readonly string[]).includes(value);
}

const en = {
  /** Long-tail text by its English phrase (see dash-phrases-ms.ts). */
  tr: (phrase: string): string => phrase,
  /** For toLocaleDateString. */
  locale: "en-MY",
  weekdaysShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  editLabel: (name: string) => `Edit ${name}`,
  deleteLabel: (name: string) => `Delete ${name}`,
  optionsFor: (name: string) => `Options for ${name}`,
  photoOf: (name: string) => `Photo of ${name}`,
  ordersAt: (when: string, count: number) => `${when} · ${count} orders`,
  // Header and nav
  navOrders: "Orders",
  navMenu: "Menu",
  navStats: "Stats",
  navPoster: "Poster",
  navSettings: "Settings",
  customerView: "Customer view",
  logOut: "Log out",
  staffBadge: (username: string) => `Staff · ${username}`,
  langSwitchLabel: "Dashboard language",

  // Plan banner
  suspended: "This shop is suspended: the bot is not taking orders.",
  trialEnded: "Your free trial has ended: the bot is not taking orders.",
  dataKept: "Your menu and orders are kept. Contact OrderBot support to continue.",
  trialLeft: (plan: string, days: number) => `Free trial (${plan} plan): ${days} day${days === 1 ? "" : "s"} left.`,

  // Orders page
  ordersTitle: "Orders",
  takingOrders: "🟢 Taking orders",
  ordersPaused: "⏸ Orders paused: the bot isn't taking orders",
  closedByHours: (opens: string | null) => `🔴 Closed by your hours${opens ? `, opens ${opens}` : ""}`,
  pauseOrders: "Pause orders",
  resumeOrders: "Resume orders",
  ordersToday: "Orders today",
  revenueToday: "Revenue today",
  onTheRail: "On the rail",
  kitchenRail: "Kitchen rail",
  allOrders: "All orders",
  liveTitle: "Orders update by themselves",
  live: "Live",
  reconnecting: "Reconnecting",
  exportCsv: "Export CSV",
  searchPlaceholder: "Search order #, name or phone",
  searchLabel: "Search orders",
  dayLabel: "Day",
  last7Days: "Last 7 days",
  today: "Today",
  yesterday: "Yesterday",
  clear: "Clear",
  enableSound: "🔔 Tap to enable sound for new orders. Your browser keeps the page silent until you tap once.",
  emptyNew: "New chat orders drop in here.",
  emptyPreparing: "Nothing on the stove.",
  emptyReady: "Nothing waiting for pickup.",
  emptyHistory: "No orders with this status in the last 7 days.",
  confirmCancel: (orderNo: string) => `Cancel order ${orderNo}?`,
  pickupReadyBy: (time: string) => `Pickup, ready by ${time}`,
  delivery: "Delivery",
  note: "Note",
  total: "Total",
  viewReceipt: "View receipt",
  markPaid: "Mark paid",
  preorderFor: (time: string) => `⏰ Pre-order for ${time}`,
  deliverTo: "Deliver to",
  via: "via",

  // Menu editor (screen-reader labels stay English for now)
  addCategory: "Add a category",
  categoryNamePh: "Name (English) e.g. Desserts",
  add: "Add",
  hidden: "Hidden",
  save: "Save",
  noItems: "No items yet.",
  soldOut: "Sold out",
  available: "Available",
  options: "Options",
  confirmDeleteItem: (name: string) => `Delete ${name}? (Tip: “Hidden” keeps it for later.)`,
  confirmDeleteGroup: (name: string) => `Delete the “${name}” choices and their options?`,
  confirmDeleteOption: (name: string) => `Delete ${name}?`,
  ruleRequiredOne: "Required · pick 1",
  ruleOptionalOne: "Optional · pick 1",
  ruleUpTo: (max: number) => `Optional · up to ${max}`,
  ruleRange: (min: number, max: number) => `Required · ${min}–${max}`,
  noOptions: "No options yet — add at least one.",
  newChoicePh: "New choice e.g. Sugar",
  addChoice: "Add choice",
  newOptionPh: "New option e.g. Ice",
  addOption: "Add option",
  newItemPh: "New item (English)",
  addItem: "Add item",
  photoLinkPh: "Photo link (https://…), optional",
  zhOptional: "中文 (optional)",

  status: { new: "New", preparing: "Preparing", ready: "Ready", completed: "Completed", cancelled: "Cancelled" } as Record<OrderStatus, string>,
  /** Button text for moving an order *to* a status. */
  action: {
    new: "Reopen",
    preparing: "Start preparing",
    ready: "Mark ready",
    completed: "Complete",
    cancelled: "Cancel",
  } as Record<OrderStatus, string>,
  payment: { unpaid: "Unpaid", proof_sent: "Proof sent", paid: "Paid" } as Record<PaymentStatus, string>,
};

export type DashStrings = typeof en;

const ms: DashStrings = {
  tr: (phrase) => MS_PHRASES[phrase] ?? phrase,
  locale: "ms-MY",
  weekdaysShort: ["Ahd", "Isn", "Sel", "Rab", "Kha", "Jum", "Sab"],
  editLabel: (name) => `Sunting ${name}`,
  deleteLabel: (name) => `Padam ${name}`,
  optionsFor: (name) => `Pilihan untuk ${name}`,
  photoOf: (name) => `Gambar ${name}`,
  ordersAt: (when, count) => `${when} · ${count} pesanan`,
  navOrders: "Pesanan",
  navMenu: "Menu",
  navStats: "Statistik",
  navPoster: "Poster",
  navSettings: "Tetapan",
  customerView: "Paparan pelanggan",
  logOut: "Log keluar",
  staffBadge: (username) => `Staf · ${username}`,
  langSwitchLabel: "Bahasa papan pemuka",

  suspended: "Kedai ini digantung: bot tidak menerima pesanan.",
  trialEnded: "Percubaan percuma anda telah tamat: bot tidak menerima pesanan.",
  dataKept: "Menu dan pesanan anda disimpan. Hubungi sokongan OrderBot untuk meneruskan.",
  trialLeft: (plan, days) => `Percubaan percuma (pelan ${plan}): tinggal ${days} hari.`,

  ordersTitle: "Pesanan",
  takingOrders: "🟢 Menerima pesanan",
  ordersPaused: "⏸ Pesanan dihentikan: bot tidak menerima pesanan",
  closedByHours: (opens) => `🔴 Tutup ikut waktu operasi${opens ? `, buka ${opens}` : ""}`,
  pauseOrders: "Henti pesanan",
  resumeOrders: "Sambung pesanan",
  ordersToday: "Pesanan hari ini",
  revenueToday: "Jualan hari ini",
  onTheRail: "Dalam barisan",
  kitchenRail: "Barisan dapur",
  allOrders: "Semua pesanan",
  liveTitle: "Pesanan dikemas kini sendiri",
  live: "Langsung",
  reconnecting: "Menyambung semula",
  exportCsv: "Eksport CSV",
  searchPlaceholder: "Cari # pesanan, nama atau telefon",
  searchLabel: "Cari pesanan",
  dayLabel: "Hari",
  last7Days: "7 hari lepas",
  today: "Hari ini",
  yesterday: "Semalam",
  clear: "Kosongkan",
  enableSound: "🔔 Tekan untuk hidupkan bunyi pesanan baru. Pelayar anda kekal senyap sehingga anda tekan sekali.",
  emptyNew: "Pesanan baru dari chat akan muncul di sini.",
  emptyPreparing: "Tiada yang sedang dimasak.",
  emptyReady: "Tiada yang menunggu diambil.",
  emptyHistory: "Tiada pesanan dengan status ini dalam 7 hari lepas.",
  confirmCancel: (orderNo) => `Batalkan pesanan ${orderNo}?`,
  pickupReadyBy: (time) => `Ambil sendiri, siap pada ${time}`,
  delivery: "Penghantaran",
  note: "Nota",
  total: "Jumlah",
  viewReceipt: "Lihat resit",
  markPaid: "Tanda dibayar",
  preorderFor: (time) => `⏰ Pra-pesanan untuk ${time}`,
  deliverTo: "Hantar ke",
  via: "melalui",

  addCategory: "Tambah kategori",
  categoryNamePh: "Nama (English) cth. Desserts",
  add: "Tambah",
  hidden: "Tersembunyi",
  save: "Simpan",
  noItems: "Belum ada item.",
  soldOut: "Habis",
  available: "Ada",
  options: "Pilihan",
  confirmDeleteItem: (name) => `Padam ${name}? (Tip: “Tersembunyi” menyimpannya untuk nanti.)`,
  confirmDeleteGroup: (name) => `Padam pilihan “${name}” dan semua opsyennya?`,
  confirmDeleteOption: (name) => `Padam ${name}?`,
  ruleRequiredOne: "Wajib · pilih 1",
  ruleOptionalOne: "Tidak wajib · pilih 1",
  ruleUpTo: (max) => `Tidak wajib · sehingga ${max}`,
  ruleRange: (min, max) => `Wajib · ${min}–${max}`,
  noOptions: "Belum ada opsyen — tambah sekurang-kurangnya satu.",
  newChoicePh: "Pilihan baru (English) cth. Sugar",
  addChoice: "Tambah pilihan",
  newOptionPh: "Opsyen baru (English) cth. Ice",
  addOption: "Tambah opsyen",
  newItemPh: "Item baru (English)",
  addItem: "Tambah item",
  photoLinkPh: "Pautan gambar (https://…), tidak wajib",
  zhOptional: "中文 (tidak wajib)",

  status: { new: "Baru", preparing: "Disediakan", ready: "Siap", completed: "Selesai", cancelled: "Dibatalkan" },
  action: {
    new: "Buka semula",
    preparing: "Mula sediakan",
    ready: "Tanda siap",
    completed: "Selesai",
    cancelled: "Batal",
  },
  payment: { unpaid: "Belum bayar", proof_sent: "Bukti dihantar", paid: "Dibayar" },
};

export const DASH: Record<DashLang, DashStrings> = { en, ms };

export function dashStrings(lang: DashLang): DashStrings {
  return DASH[lang];
}
