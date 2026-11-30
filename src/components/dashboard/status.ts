import type { OrderStatus } from "@/core/domain";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "New",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const STATUS_STYLE: Record<OrderStatus, string> = {
  new: "text-sambal",
  preparing: "text-[#b07d00]",
  ready: "text-pandan",
  completed: "text-ink/45",
  cancelled: "text-ink/45 line-through",
};

/** Button text for moving an order *to* a status. */
export const ACTION_LABEL: Record<OrderStatus, string> = {
  new: "Reopen",
  preparing: "Start preparing",
  ready: "Mark ready",
  completed: "Complete",
  cancelled: "Cancel",
};
