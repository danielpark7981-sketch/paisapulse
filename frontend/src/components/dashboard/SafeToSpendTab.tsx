"use client";

import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Calculator, SlidersHorizontal } from "lucide-react";
import type { SafeToSpendData, WhatIfResponse } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface SafeToSpendTabProps {
  safeToSpend: SafeToSpendData;
  whatIfResult: WhatIfResponse | null;
  onUpdateBudget: (payload: {
    fixed_bills: number;
    savings_goal: number;
    remaining_days: number;
  }) => Promise<void>;
  onSimulateWhatIf: (amount: number, label: string) => Promise<void>;
}

export default function SafeToSpendTab({
  safeToSpend,
  whatIfResult,
  onUpdateBudget,
  onSimulateWhatIf,
}: SafeToSpendTabProps) {
  const [fixedBills, setFixedBills] = useState(safeToSpend.fixed_bills);
  const [savingsGoal, setSavingsGoal] = useState(safeToSpend.savings_goal);
  const [remainingDays, setRemainingDays] = useState(safeToSpend.remaining_days);
  const [syncing, setSyncing] = useState(false);

  const [whatIfLabel, setWhatIfLabel] = useState("Weekend Goa Flight");
  const [whatIfAmount, setWhatIfAmount] = useState("4500");
  const [simLoading, setSimLoading] = useState(false);

  const firstRender = useRef(true);

  useEffect(() => {
    setFixedBills(safeToSpend.fixed_bills);
    setSavingsGoal(safeToSpend.savings_goal);
    setRemainingDays(safeToSpend.remaining_days);
  }, [safeToSpend.fixed_bills, safeToSpend.savings_goal, safeToSpend.remaining_days]);

  // Debounced auto-recalculation when user drags sliders
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (
      fixedBills === safeToSpend.fixed_bills &&
      savingsGoal === safeToSpend.savings_goal &&
      remainingDays === safeToSpend.remaining_days
    ) {
      return;
    }
    const timer = setTimeout(async () => {
      setSyncing(true);
      try {
        await onUpdateBudget({
          fixed_bills: fixedBills,
          savings_goal: savingsGoal,
          remaining_days: remainingDays,
        });
      } finally {
        setSyncing(false);
      }
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedBills, savingsGoal, remainingDays]);

  async function handleWhatIfSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(whatIfAmount);
    if (isNaN(amt) || amt <= 0) return;
    setSimLoading(true);
    try {
      await onSimulateWhatIf(amt, whatIfLabel || "Planned Purchase");
    } finally {
      setSimLoading(false);
    }
  }

  // Visual stacked allocation percentages
  const totalBase = Math.max(safeToSpend.liquid_cash, 1);
  const billsPct = Math.min(100, Math.round((fixedBills / totalBase) * 100));
  const autopayPct = Math.min(
    100 - billsPct,
    Math.round((safeToSpend.upcoming_autopay / totalBase) * 100)
  );
  const savingsPct = Math.min(
    100 - billsPct - autopayPct,
    Math.round((savingsGoal / totalBase) * 100)
  );
  const poolPct = Math.max(0, 100 - billsPct - autopayPct - savingsPct);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Live Sliders + Stacked Allocation Bar */}
      <div className="space-y-6 lg:col-span-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#059669]" />
              <h3 className="font-display text-base font-bold text-slate-900">
                Interactive Safe-to-Spend Engine
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-[#064E3B]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
              {syncing ? "Recalculating in DuckDB..." : safeToSpend.verified_by}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
              <p className="text-xs font-semibold text-[#064E3B]">Daily Safe-to-Spend</p>
              <p
                data-testid="daily-safe-to-spend-value"
                className="mt-1 font-display text-2xl font-extrabold text-[#064E3B] tabular-nums"
              >
                {formatINR(safeToSpend.daily_safe_to_spend)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-500">Disposable Pool</p>
              <p className="mt-1 font-display text-xl font-bold text-slate-900 tabular-nums">
                {formatINR(safeToSpend.disposable_pool)}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-1">
              <p className="text-xs font-semibold text-slate-500">Liquid Cash</p>
              <p className="mt-1 font-display text-xl font-bold text-slate-900 tabular-nums">
                {formatINR(safeToSpend.liquid_cash)}
              </p>
            </div>
          </div>

          {/* Stacked Budget Allocation Bar */}
          <div className="mt-6">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Liquid Cash Allocation</span>
              <span className="tabular-nums">{formatINR(safeToSpend.liquid_cash)}</span>
            </div>
            <div className="mt-2 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="bg-slate-700 transition-all duration-300"
                style={{ width: `${billsPct}%` }}
                title={`Fixed Bills: ${formatINR(fixedBills)}`}
              />
              <div
                className="bg-[#D97706] transition-all duration-300"
                style={{ width: `${autopayPct}%` }}
                title={`Upcoming AutoPay: ${formatINR(safeToSpend.upcoming_autopay)}`}
              />
              <div
                className="bg-sky-600 transition-all duration-300"
                style={{ width: `${savingsPct}%` }}
                title={`Savings Goal: ${formatINR(savingsGoal)}`}
              />
              <div
                className="bg-[#059669] transition-all duration-300"
                style={{ width: `${poolPct}%` }}
                title={`Daily Pool: ${formatINR(safeToSpend.disposable_pool)}`}
              />
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs text-slate-600 sm:grid-cols-4">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
                Fixed Bills ({billsPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
                AutoPay ({autopayPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
                Savings ({savingsPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#059669]" />
                Daily Pool ({poolPct}%)
              </span>
            </div>
          </div>

          {/* Sliders */}
          <div className="mt-6 space-y-5 border-t border-slate-100 pt-5">
            <div>
              <div className="flex justify-between text-xs font-semibold text-slate-800">
                <label htmlFor="fixed-bills-slider">Fixed Monthly Bills (Rent, Wi-Fi)</label>
                <span className="tabular-nums text-slate-950">{formatINR(fixedBills, 0)}</span>
              </div>
              <input
                id="fixed-bills-slider"
                type="range"
                min={0}
                max={Math.max(40000, Math.round(safeToSpend.liquid_cash * 0.7))}
                step={500}
                value={fixedBills}
                onChange={(e) => setFixedBills(Number(e.target.value))}
                className="mt-2 w-full accent-[#059669]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold text-slate-800">
                <label htmlFor="savings-goal-slider">Monthly Savings / SIP Goal</label>
                <span className="tabular-nums text-slate-950">{formatINR(savingsGoal, 0)}</span>
              </div>
              <input
                id="savings-goal-slider"
                type="range"
                min={0}
                max={Math.max(30000, Math.round(safeToSpend.liquid_cash * 0.5))}
                step={500}
                value={savingsGoal}
                onChange={(e) => setSavingsGoal(Number(e.target.value))}
                className="mt-2 w-full accent-[#059669]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold text-slate-800">
                <label htmlFor="days-slider">Remaining Days Until Next Salary</label>
                <span className="tabular-nums text-slate-950">{remainingDays} days</span>
              </div>
              <input
                id="days-slider"
                type="range"
                min={1}
                max={31}
                step={1}
                value={remainingDays}
                onChange={(e) => setRemainingDays(Number(e.target.value))}
                className="mt-2 w-full accent-[#059669]"
              />
            </div>
          </div>
        </div>

        {/* Friend-Transfer vs True Salary Split */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Friend-Transfer Exclusion vs. True Salary
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            UPI split credits are tagged <code className="rounded bg-slate-100 px-1 py-0.5">is_friend_transfer=true</code> so group dinners never distort your income.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="text-xs font-semibold text-[#064E3B]">Verified Salary Credits</p>
              <p className="mt-1 font-display text-2xl font-extrabold text-[#064E3B] tabular-nums">
                {formatINR(safeToSpend.total_salary_credits)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-600">
                Excluded Friend Splits ({safeToSpend.friend_transfer_count} txns)
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-slate-900 tabular-nums">
                {formatINR(safeToSpend.total_friend_transfers)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right: What-If Purchase Simulator */}
      <div className="lg:col-span-5">
        <div className="sticky top-24 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#059669]" />
            <h3 className="font-display text-base font-bold text-slate-900">
              What-If Purchase Simulator
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Check the exact daily impact of a purchase in DuckDB before paying.
          </p>

          <form onSubmit={handleWhatIfSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="whatif-label" className="block text-xs font-semibold text-slate-700">
                Purchase Item
              </label>
              <input
                id="whatif-label"
                type="text"
                value={whatIfLabel}
                onChange={(e) => setWhatIfLabel(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#059669] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="whatif-amount" className="block text-xs font-semibold text-slate-700">
                Purchase Amount (₹)
              </label>
              <input
                id="whatif-amount"
                type="number"
                min={1}
                step="1"
                value={whatIfAmount}
                onChange={(e) => setWhatIfAmount(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums text-slate-900 focus:border-[#059669] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { label: "Concert Tickets", amt: "3500" },
                { label: "New Sneakers", amt: "6000" },
                { label: "Weekend Flight", amt: "4500" },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setWhatIfLabel(preset.label);
                    setWhatIfAmount(preset.amt);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {preset.label} (₹{preset.amt})
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={simLoading}
              className="w-full rounded-xl bg-[#064E3B] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#059669] disabled:opacity-60"
            >
              {simLoading ? "Simulating..." : "Simulate What-If Impact"}
            </button>
          </form>

          {whatIfResult && (
            <div
              data-testid="what-if-result"
              className={`mt-6 rounded-2xl border p-5 ${
                whatIfResult.affordable
                  ? "border-emerald-200 bg-emerald-50/70"
                  : "border-rose-200 bg-rose-50/70"
              }`}
            >
              <p className="text-xs font-bold text-slate-800">
                {whatIfResult.purchase_label} ({formatINR(whatIfResult.purchase_amount)})
              </p>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-white p-3">
                  <p className="text-[11px] font-medium text-slate-500">Before</p>
                  <p className="mt-0.5 font-display text-base font-bold text-slate-700 tabular-nums">
                    {formatINR(whatIfResult.current_daily_safe_to_spend)}/d
                  </p>
                </div>
                <div className="rounded-xl bg-white p-3">
                  <p className="text-[11px] font-medium text-slate-500">After</p>
                  <p className="mt-0.5 font-display text-base font-extrabold text-[#064E3B] tabular-nums">
                    {formatINR(whatIfResult.new_daily_safe_to_spend)}/d
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-600">Daily Delta</span>
                <span className="font-bold text-rose-700 tabular-nums">
                  {formatINR(whatIfResult.daily_delta)} / day
                </span>
              </div>
              <p className="mt-2 text-[11px] font-medium text-[#064E3B]">
                {whatIfResult.verified_by}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
