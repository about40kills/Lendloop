"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { Check, PackageCheck, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { LoanStatus } from "../../../convex/lib/domain";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { errorMessage } from "@/lib/errors";

type Props = {
  loanId: Id<"loans">;
  status: LoanStatus;
  role: "owner" | "borrower" | "admin";
  toolName: string;
  returnRequestedAt?: number;
};

/**
 * Buttons for the transitions the viewer is allowed to make. Hiding a button
 * is only a UX nicety: the backend rejects any transition the role can't make.
 */
export function LoanActions({ loanId, status, role, toolName, returnRequestedAt }: Props) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const markHandedBack = useMutation(api.loans.markHandedBack);
  const confirmReturn = useMutation(api.loans.confirmReturn);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (role === "owner" && status === "pending") {
    return (
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await approve({ loanId });
              if (r.autoDeclined > 0) {
                toast.info(`${r.autoDeclined} overlapping request(s) were declined automatically.`);
              }
            }, "Request approved. The borrower has been notified.")
          }
        >
          <Check data-icon="inline-start" aria-hidden="true" /> Approve
        </Button>
        <ConfirmDialog
          trigger={
            <Button variant="outline" disabled={busy}>
              <X data-icon="inline-start" aria-hidden="true" /> Decline
            </Button>
          }
          title="Decline this request?"
          description={`The borrower will be notified that you can't lend the ${toolName} for these dates.`}
          confirmLabel="Decline request"
          onConfirm={() => run(() => decline({ loanId }), "Request declined.")}
        />
      </div>
    );
  }

  if (role === "owner" && status === "approved") {
    return (
      <ConfirmDialog
        trigger={
          <Button disabled={busy} variant={returnRequestedAt ? "default" : "outline"}>
            <PackageCheck data-icon="inline-start" aria-hidden="true" /> Confirm return
          </Button>
        }
        title="Confirm you have your tool back?"
        description={`This completes the loan of your ${toolName}. Only confirm once it's physically back with you.`}
        confirmLabel="Yes, it's back"
        destructive={false}
        onConfirm={() => run(() => confirmReturn({ loanId }), "Return confirmed. Loan completed.")}
      />
    );
  }

  if (role === "borrower" && status === "pending") {
    return (
      <ConfirmDialog
        trigger={
          <Button variant="outline" disabled={busy}>
            <X data-icon="inline-start" aria-hidden="true" /> Cancel request
          </Button>
        }
        title="Cancel this request?"
        description="The owner will no longer see this request."
        confirmLabel="Cancel request"
        onConfirm={() => run(() => cancel({ loanId }), "Request cancelled.")}
      />
    );
  }

  if (role === "borrower" && status === "approved") {
    return returnRequestedAt ? (
      <p className="text-sm text-muted-foreground">Waiting for the owner to confirm the return.</p>
    ) : (
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => run(() => markHandedBack({ loanId }), "Thanks! The owner will confirm the return.")}
      >
        <Undo2 data-icon="inline-start" aria-hidden="true" /> I&apos;ve handed it back
      </Button>
    );
  }

  return null;
}
