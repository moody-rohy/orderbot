/*
 * Who may do what in the dashboard. The server checks this in every page, server action and
 * API route (requireTenant / requireSession in src/server/auth.ts); hiding UI is only cosmetic.
 */
export type Role = "owner" | "staff";

export const PERMISSIONS = [
  /** Orders page, live order list. */
  "orders",
  /** Move an order along (preparing, ready, completed, cancelled). */
  "orderStatus",
  /** Mark paid, view the customer's transfer screenshot. */
  "payments",
  /** Sold-out toggles for items and options. */
  "soldOut",
  /** Add, edit, hide and delete categories, items and options. */
  "menu",
  /** The shop-wide busy-hour pause. */
  "pause",
  /** Settings, bot tokens, owner chats, staff. */
  "settings",
  "stats",
  "export",
  "poster",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const STAFF_CAN: ReadonlySet<Permission> = new Set(["orders", "orderStatus", "payments", "soldOut"]);

export function can(role: Role, permission: Permission): boolean {
  return role === "owner" || STAFF_CAN.has(permission);
}

/** Staff usernames: lowercase, 3–30 of a-z 0-9 _ . -, starting with a letter or digit. "owner" is reserved. */
export const STAFF_USERNAME = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
export const OWNER_USERNAME = "owner";
export const MAX_STAFF = 10;
