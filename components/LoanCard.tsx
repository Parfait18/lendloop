import type { ReactNode } from "react";
import type { LoanStatus } from "@/convex/lib/constants";
import { formatRelative } from "@/lib/format";
import { Badge, Card } from "./ui";

type LoanView = {
  toolName: string;
  startDate: string;
  endDate: string;
  status: LoanStatus;
  isOverdue: boolean;
  events: { _id: string; status: "sent" | "failed"; detail: string; at: number }[];
};

const STATUS_TONE: Record<LoanStatus, "green" | "amber" | "red" | "stone" | "blue"> = {
  requested: "blue",
  approved: "green",
  declined: "red",
  cancelled: "stone",
  returned: "stone",
  expired: "stone",
};

export default function LoanCard({
  loan,
  counterpart,
  children,
}: {
  loan: LoanView;
  counterpart: string;
  children?: ReactNode;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{loan.toolName}</h3>
          <p className="text-sm text-stone-600">
            {loan.startDate} → {loan.endDate} · {counterpart}
          </p>
        </div>
        <div className="flex gap-2">
          {loan.isOverdue && <Badge tone="red">Overdue</Badge>}
          <Badge tone={STATUS_TONE[loan.status]}>{loan.status}</Badge>
        </div>
      </div>

      {loan.events.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-stone-100 pt-3 text-xs text-stone-600">
          {loan.events.map((event) => (
            <li key={event._id} className={event.status === "failed" ? "text-red-700" : undefined}>
              {event.status === "sent" ? "✓" : "⚠"} {event.detail} {formatRelative(event.at)}
            </li>
          ))}
        </ul>
      )}

      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </Card>
  );
}
