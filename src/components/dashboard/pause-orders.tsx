import { Pause, Play } from "lucide-react";
import { setOrdersPausedAction } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import type { DashStrings } from "@/lib/dash-i18n";
import type { OrderingStatus } from "@/core/time";
import { cn } from "@/lib/utils";

/**
 * Busy-hour switch for the orders page header. A plain server-action form, so it
 * works before hydration; the hidden field carries the target value.
 */
export function PauseOrders({ status, nextOpenText, t }: { status: OrderingStatus; nextOpenText: string | null; t: DashStrings }) {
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
          ? t.takingOrders
          : paused
            ? t.ordersPaused
            : t.closedByHours(nextOpenText)}
      </p>
      <form action={setOrdersPausedAction}>
        <input type="hidden" name="paused" value={paused ? "false" : "true"} />
        <Button type="submit" size="lg" variant={paused ? "default" : "destructive"} data-testid="pause-orders">
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          {paused ? t.resumeOrders : t.pauseOrders}
        </Button>
      </form>
    </div>
  );
}
