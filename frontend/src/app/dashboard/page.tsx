import React, { Suspense } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm font-semibold text-slate-500">
          Loading PaisaPulse Workspace...
        </div>
      }
    >
      <DashboardShell />
    </Suspense>
  );
}
