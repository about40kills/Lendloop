"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { ArrowLeftRight } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/common/page-header";
import { LoanTabsPage } from "@/components/loans/loan-tabs-page";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <>
      <PageHeader title="My requests" description="Tools you've asked to borrow, and loans you currently have." />
      <LoanTabsPage
        loans={loans}
        role="borrower"
        emptyIcon={ArrowLeftRight}
        emptyTitle="No borrowing requests yet"
        emptyDescription="Find something you need and send the owner a request."
        emptyAction={
          <Button asChild>
            <Link href="/dashboard/tools">Browse tools</Link>
          </Button>
        }
      />
    </>
  );
}
