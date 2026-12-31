"use client";

import React, { useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { RecentTransaction } from "@/lib/api";
import { formatINR, getInitials } from "@/lib/format";

type FilterType = "all" | "autopay" | "friend_splits" | "failed_debits";

interface TransactionsTabProps {
  transactions: RecentTransaction[];
  searchQuery: string;
}

export default function TransactionsTab({
  transactions,
  searchQuery,
}: TransactionsTabProps) {
  const [filter, setFilter] = useState<FilterType>("all");

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((t) => {
      if (filter === "autopay" && !t.is_autopay) return false;
      if (filter === "friend_splits" && !t.is_friend_transfer) return false;
      if (filter === "failed_debits" && t.status !== "failed_debited") return false;
      if (q) {
        const hay = `${t.merchant_normalized} ${t.category} ${t.channel} ${t.txn_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, searchQuery, filter]);

  return (
    <div className="rounded-xl border border-[#ECEDF0] bg-white dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
      {/* Filter Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEDF0] px-5 py-4 dark:border-[#2C2C2E]">
        <div>
          <h3 className="font-display text-sm font-bold text-[#44475B] dark:text-[#F1F2F6]">
            Transactions Ledger ({filtered.length})
          </h3>
          {searchQuery && (
            <p className="text-[11px] text-[#7C7E8C]">
              Filtering by &ldquo;{searchQuery}&rdquo;
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all" as FilterType, label: "All" },
            { id: "autopay" as FilterType, label: "AutoPay" },
            { id: "friend_splits" as FilterType, label: "Friend Splits" },
            { id: "failed_debits" as FilterType, label: "Failed Debits" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === f.id
                  ? "bg-[#00D09C] text-white"
                  : "border border-[#ECEDF0] bg-[#F8F9FA] text-[#7C7E8C] hover:text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-slate-300"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Groww-Style Rows */}
      <div className="divide-y divide-[#ECEDF0] dark:divide-[#2C2C2E]">
        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-[#7C7E8C]">
            No matching transactions found.
          </div>
        ) : (
          filtered.map((txn) => (
            <div
              key={txn.txn_id}
              className="flex items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-[#F8F9FA]/80 dark:hover:bg-[#121212]/60"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#ECEDF0] bg-[#F8F9FA] text-xs font-bold text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]">
                  {getInitials(txn.merchant_normalized)}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-semibold text-[#44475B] dark:text-[#F1F2F6]">
                      {txn.merchant_normalized}
                    </p>
                    {txn.is_friend_transfer && (
                      <span className="rounded-full bg-[#F8F9FA] px-2 py-0.5 text-[10px] font-semibold text-[#7C7E8C] dark:bg-[#2C2C2E] dark:text-slate-300">
                        Friend Split (Excluded)
                      </span>
                    )}
                    {txn.is_autopay && (
                      <span className="rounded-full bg-[#FFB61B]/15 px-2 py-0.5 text-[10px] font-bold text-[#D97706] dark:text-[#FFB61B]">
                        AutoPay
                      </span>
                    )}
                    {txn.status === "failed_debited" && (
                      <span className="rounded-full bg-[#EB5B3C]/15 px-2 py-0.5 text-[10px] font-bold text-[#EB5B3C]">
                        Failed Debit
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#7C7E8C]">
                    <span className="tabular-nums">{txn.txn_date}</span>
                    <span>•</span>
                    <span>{txn.category}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-0.5 text-[#00B386]">
                      <ShieldCheck className="h-3 w-3" /> PII Scrubbed
                    </span>
                  </div>
                </div>
              </div>

              <div className="shrink-0 text-right">
                <p
                  className={`text-sm font-bold tabular-nums ${
                    txn.txn_type === "credit"
                      ? "text-[#00B386]"
                      : "text-[#44475B] dark:text-[#F1F2F6]"
                  }`}
                >
                  {txn.txn_type === "credit" ? "+" : "-"}
                  {formatINR(txn.amount)}
                </p>
                <p className="text-[10px] font-medium uppercase text-[#7C7E8C]">
                  {txn.channel}
                </p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
