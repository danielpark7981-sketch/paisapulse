"use client";

import React from "react";
import { AlertTriangle, ArrowRight, CheckCircle2 } from "lucide-react";
import type { AutoPayResponse } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface AutoPayTabProps {
  autopay: AutoPayResponse | null;
  onAction: (
    merchant: string,
    action: "cancelled" | "false_positive" | "active"
  ) => Promise<void>;
}

export default function AutoPayTab({ autopay, onAction }: AutoPayTabProps) {
  const leaks = autopay?.leaks ?? [];

  return (
    <div className="space-y-5">
      {/* Clean Summary Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#D97706] dark:text-[#FFB61B]">
            <AlertTriangle className="h-4 w-4" />
            DuckDB LAG() AutoPay Leak Detector
          </span>
          <h3 className="mt-1 font-display text-base font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
            Silent UPI Price-Creep &amp; Trial Conversions
          </h3>
          <p className="mt-0.5 text-xs text-[#7C7E8C]">
            Spots 28–31 day recurring debits with &ge;10% price hikes or ₹2 trial conversions.
          </p>
        </div>

        <div className="rounded-lg border border-[#FFB61B]/40 bg-[#FFB61B]/10 px-4 py-2.5 text-right">
          <p className="text-[10px] font-bold uppercase text-[#7C7E8C] dark:text-slate-300">
            Active Annualized Leak
          </p>
          <p className="font-display text-xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
            {formatINR(autopay?.total_annualized_leak_inr ?? 0)}
            <span className="text-xs font-medium text-[#7C7E8C]"> / yr</span>
          </p>
        </div>
      </div>

      {leaks.length === 0 ? (
        <div className="rounded-xl border border-[#ECEDF0] bg-white p-10 text-center dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <CheckCircle2 className="mx-auto h-8 w-8 text-[#00D09C]" />
          <p className="mt-3 font-display text-sm font-bold text-[#44475B] dark:text-[#F1F2F6]">
            No AutoPay Price-Creep Leaks Found
          </p>
          <p className="mt-1 text-xs text-[#7C7E8C]">
            All recurring UPI mandates in this ledger are stable.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {leaks.map((leak) => (
            <div
              key={leak.mandate_id}
              className="flex flex-col justify-between rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      leak.leak_type === "trial_conversion"
                        ? "bg-[#FFB61B]/15 text-[#D97706] dark:text-[#FFB61B]"
                        : "bg-[#EB5B3C]/12 text-[#EB5B3C]"
                    }`}
                  >
                    {leak.leak_type === "trial_conversion"
                      ? "Silent Trial Conversion"
                      : `+${leak.hike_pct}% Price Hike`}
                  </span>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      leak.status === "active"
                        ? "bg-[#F8F9FA] text-[#7C7E8C] dark:bg-[#2C2C2E] dark:text-slate-300"
                        : "bg-[#00D09C]/15 text-[#00B386]"
                    }`}
                  >
                    {leak.status === "active"
                      ? "Active"
                      : leak.status === "cancelled"
                      ? "Marked Cancelled"
                      : "False Positive"}
                  </span>
                </div>

                <h4 className="mt-3 font-display text-base font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
                  {leak.merchant_normalized}
                </h4>
                <p className="text-xs text-[#7C7E8C]">
                  {leak.cycle_days}-day cycle • {leak.prev_date} → {leak.curr_date}
                </p>

                <div className="mt-4 flex items-center justify-between rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] p-3.5 dark:border-[#2C2C2E] dark:bg-[#121212]">
                  <div>
                    <p className="text-[10px] font-medium text-[#7C7E8C]">Previous</p>
                    <p className="font-display text-sm font-bold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                      {formatINR(leak.prev_amount)}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#7C7E8C]" />
                  <div>
                    <p className="text-[10px] font-medium text-[#7C7E8C]">Current</p>
                    <p className="font-display text-sm font-extrabold text-[#EB5B3C] tabular-nums">
                      {formatINR(leak.curr_amount)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-medium text-[#7C7E8C]">Annual Leak</p>
                    <p className="font-display text-sm font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                      {formatINR(leak.annualized_leak_inr)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => onAction(leak.merchant_normalized, "cancelled")}
                  className="flex-1 rounded-lg bg-[#00D09C] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#00B386]"
                >
                  Mark Cancelled
                </button>
                <button
                  type="button"
                  onClick={() => onAction(leak.merchant_normalized, "false_positive")}
                  className="rounded-lg border border-[#ECEDF0] bg-white px-3 py-2 text-xs font-semibold text-[#7C7E8C] transition hover:text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-slate-300"
                >
                  False Positive
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
