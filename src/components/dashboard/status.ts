// Labels live in src/lib/dash-i18n.ts (t.status, t.action) so they follow the dashboard language.
import type { OrderStatus } from "@/core/domain";

export const STATUS_STYLE: Record<OrderStatus, string> = {
  new: "text-sambal",
  preparing: "text-[#b07d00]",
  ready: "text-pandan",
  completed: "text-ink/45",
  cancelled: "text-ink/45 line-through",
};

