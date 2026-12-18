"use client";

import { useQuery } from "convex/react";
import { Inbox } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { PageHeader } from "@/components/common/page-header";
import { LoanTabsPage } from "@/components/loans/loan-tabs-page";

export default function IncomingRequestsPage() {
  const loans = useQuery(api.loans.incoming);
  return (
    <>
      <PageHeader
        title="Incoming requests"
        description="Approve or decline requests for your tools, and confirm returns."
      />
      <LoanTabsPage
        loans={loans}
        role="owner"
        emptyIcon={Inbox}
        emptyTitle="No requests yet"
        emptyDescription="When a neighbor asks to borrow one of your tools, it will appear here."
      />
    </>
  );
}
