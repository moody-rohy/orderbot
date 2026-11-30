import type { OrderStatus } from "@/core/domain";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "New",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const STATUS_STYLE: Record<OrderStatus, string> = {
  new: "bg-amber-100 text-amber-900 border-amber-200",
  preparing: "bg-sky-100 text-sky-900 border-sky-200",
  ready: "bg-emerald-100 text-emerald-900 border-emerald-200",
  completed: "bg-neutral-100 text-neutral-600 border-neutral-200",
  cancelled: "bg-red-50 text-red-700 border-red-200",
};

/** Button text for moving an order *to* a status. */
export const ACTION_LABEL: Record<OrderStatus, string> = {
  new: "Reopen",
  preparing: "Start preparing",
  ready: "Mark ready",
  completed: "Complete",
  cancelled: "Cancel",
};
