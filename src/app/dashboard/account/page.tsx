"use client";

import { UserProfile } from "@clerk/nextjs";
import { BadgeCheck, Shield, UserRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/common/page-header";
import { useMe } from "@/components/dashboard/app-shell";
import { formatTimestamp } from "@/lib/dates";

export default function AccountPage() {
  const me = useMe();
  return (
    <>
      <PageHeader title="Account" description="Your LendLoop profile and sign-in settings." />
      <Card>
        <CardHeader>
          <CardTitle>LendLoop membership</CardTitle>
          <CardDescription>Roles and trust are managed by LendLoop administrators.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-3">
            <UserRound aria-hidden="true" className="size-5 text-primary" />
            <div>
              <p className="text-sm text-muted-foreground">Name</p>
              <p className="font-medium">{me.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Shield aria-hidden="true" className="size-5 text-primary" />
            <div>
              <p className="text-sm text-muted-foreground">Role</p>
              <p className="font-medium">{me.role === "admin" ? "Administrator" : "Member"}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <BadgeCheck aria-hidden="true" className="size-5 text-primary" />
            <div>
              <p className="text-sm text-muted-foreground">Trusted Lender</p>
              <p className="font-medium">{me.isTrustedLender ? "Yes" : "Not yet"}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-3">Member since {formatTimestamp(me.createdAt)}</p>
        </CardContent>
      </Card>
      <div className="overflow-x-auto">
        <UserProfile routing="hash" />
      </div>
    </>
  );
}
