import { Pause, Play } from "lucide-react";
import { setOrdersPausedAction } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import type { OrderingStatus } from "@/core/time";
import { cn } from "@/lib/utils";

/**
 * Busy-hour switch for the orders page header. A plain server-action form, so it
 * works before hydration; the hidden field carries the target value.
 */
export function PauseOrders({ status, nextOpenText }: { status: OrderingStatus; nextOpenText: string | null }) {
  const paused = !status.open && status.reason === "paused";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p
        data-testid="ordering-status"
        className={cn(
          "rounded-full px-3 py-1 text-sm font-semibold",
          status.open ? "bg-pandan/15 text-pandan-deep" : "bg-sambal/15 text-sambal",
        )}
      >
        {status.open
          ? "🟢 Taking orders"
          : paused
            ? "⏸ Orders paused: the bot isn't taking orders"
            : `🔴 Closed by your hours${nextOpenText ? `, opens ${nextOpenText}` : ""}`}
      </p>
      <form action={setOrdersPausedAction}>
        <input type="hidden" name="paused" value={paused ? "false" : "true"} />
        <Button type="submit" size="lg" variant={paused ? "default" : "destructive"} data-testid="pause-orders">
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          {paused ? "Resume orders" : "Pause orders"}
        </Button>
      </form>
    </div>
  );
}
