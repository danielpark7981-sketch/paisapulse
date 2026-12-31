"use client";

import React, { useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { CheckCircle2, FlaskConical, ShieldCheck, Zap } from "lucide-react";
import type {
  AutoPayResponse,
  ExpAVariant,
  PMDashboardData,
  SafeToSpendData,
} from "@/lib/api";
import { formatINR } from "@/lib/format";
import { EXP_A_FLAG_KEY } from "@/lib/posthog";

const PIE_COLORS = ["#00D09C", "#0284C7", "#6366F1", "#FFB61B", "#EB5B3C", "#7C7E8C"];

interface PMAnalyticsTabProps {
  pmData: PMDashboardData | null;
  expAVariant: ExpAVariant;
  safeToSpend: SafeToSpendData;
  autopay: AutoPayResponse | null;
  onToggleExpA: () => void;
}

export default function PMAnalyticsTab({
  pmData,
  expAVariant,
  safeToSpend,
  autopay,
  onToggleExpA,
}: PMAnalyticsTabProps) {
  const pieData = useMemo(
    () =>
      safeToSpend.category_breakdown.slice(0, 6).map((c) => ({
        name: c.category,
        value: Math.round(c.total_amount),
      })),
    [safeToSpend.category_breakdown]
  );

  return (
    <div className="space-y-5">
      {/* PostHog Experiment A Toggle */}
      <section className="rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#00D09C]">
              <FlaskConical className="h-4 w-4" />
              PostHog Experiment A ({EXP_A_FLAG_KEY})
            </span>
            <h3 className="mt-1 font-display text-base font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
              Live Onboarding Variant Toggle
            </h3>
          </div>

          <button
            type="button"
            data-testid="toggle-exp-a-btn"
            onClick={onToggleExpA}
            className="inline-flex items-center gap-2 rounded-lg bg-[#00D09C] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#00B386]"
          >
            Variant: <span className="rounded bg-white/20 px-1.5 py-0.5 font-mono">{expAVariant}</span>
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-[#ECEDF0] bg-[#F8F9FA] p-4 dark:border-[#2C2C2E] dark:bg-[#121212]">
          {expAVariant === "treatment_reveal" ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="rounded-full bg-[#00D09C]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#00B386]">
                  treatment_reveal • Instant Leak Reveal
                </span>
                <p className="mt-2 font-display text-2xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                  {formatINR(safeToSpend.daily_safe_to_spend)} / day
                </p>
              </div>
              <div className="rounded-lg border border-[#FFB61B]/40 bg-[#FFB61B]/10 px-4 py-2.5 text-right">
                <p className="text-[10px] font-bold uppercase text-[#7C7E8C]">Leaks Found</p>
                <p className="font-display text-lg font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                  {autopay?.active_leak_count ?? 0} • {formatINR(autopay?.total_annualized_leak_inr ?? 0)}/yr
                </p>
              </div>
            </div>
          ) : (
            <div className="grid items-center gap-4 sm:grid-cols-2">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={42}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {pieData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatINR(Number(val ?? 0), 0)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5">
                <span className="rounded-full bg-[#ECEDF0] px-2.5 py-0.5 text-[11px] font-bold text-[#44475B] dark:bg-[#2C2C2E] dark:text-slate-200">
                  control_pie • Category Pie Chart
                </span>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {pieData.map((d, i) => (
                    <div key={d.name} className="flex items-center gap-1.5 text-xs">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                      />
                      <span className="truncate text-[#7C7E8C] dark:text-slate-300">{d.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4 Guardrail KPI Tiles */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-[#ECEDF0] bg-white p-4 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7C7E8C]">
            <Zap className="h-3.5 w-3.5 text-[#00D09C]" /> Cache Hit Rate
          </div>
          <p className="mt-1.5 font-display text-2xl font-extrabold text-[#00B386] tabular-nums">
            {pmData ? `${pmData.merchant_cache_hit_rate}%` : "100%"}
          </p>
        </div>

        <div className="rounded-xl border border-[#ECEDF0] bg-white p-4 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7C7E8C]">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#00D09C]" /> Math Verifier
          </div>
          <p className="mt-1.5 font-display text-2xl font-extrabold text-[#00B386] tabular-nums">
            {pmData ? `${pmData.guardrails.math_verifier_pass_rate}%` : "100%"}
          </p>
        </div>

        <div className="rounded-xl border border-[#ECEDF0] bg-white p-4 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7C7E8C]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#00D09C]" /> PII Masked
          </div>
          <p className="mt-1.5 font-display text-2xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
            {pmData?.guardrails.pii_tokens_masked_total ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-[#ECEDF0] bg-white p-4 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <p className="text-[11px] font-semibold text-[#7C7E8C]">SEBI Refusals</p>
          <p className="mt-1.5 font-display text-2xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
            {pmData?.guardrails.regulatory_refusals_enforced ?? 0}
          </p>
        </div>
      </section>

      {/* analytics/sql/ Outputs */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <h4 className="font-display text-xs font-bold text-[#44475B] dark:text-[#F1F2F6]">
            <code>analytics/sql/weekly_cohort_retention.sql</code>
          </h4>
          <table className="mt-3 w-full text-left text-xs">
            <thead className="border-b border-[#ECEDF0] text-[#7C7E8C] dark:border-[#2C2C2E]">
              <tr>
                <th className="py-1.5">Segment</th>
                <th className="py-1.5">Week</th>
                <th className="py-1.5 text-right">Retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEDF0] dark:divide-[#2C2C2E]">
              {(pmData?.sql_outputs.weekly_cohort_retention_sql ?? [])
                .filter((r) => r.week_number <= 3)
                .map((r, i) => (
                  <tr key={i}>
                    <td className="py-1.5 font-medium text-[#44475B] dark:text-slate-200">
                      {r.cohort_segment}
                    </td>
                    <td className="py-1.5 tabular-nums text-[#7C7E8C]">W{r.week_number}</td>
                    <td className="py-1.5 text-right font-bold tabular-nums text-[#00B386]">
                      {r.retention_pct}%
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <h4 className="font-display text-xs font-bold text-[#44475B] dark:text-[#F1F2F6]">
            <code>analytics/sql/autopay_price_creep.sql</code>
          </h4>
          <div className="mt-3 space-y-2">
            {(pmData?.sql_outputs.autopay_price_creep_sql ?? []).length === 0 ? (
              <p className="text-xs text-[#7C7E8C]">No active LAG() price-creep leaks.</p>
            ) : (
              pmData?.sql_outputs.autopay_price_creep_sql.map((l) => (
                <div
                  key={l.mandate_id}
                  className="flex items-center justify-between rounded-lg bg-[#F8F9FA] px-3 py-2 text-xs dark:bg-[#121212]"
                >
                  <span className="font-semibold text-[#44475B] dark:text-[#F1F2F6]">
                    {l.merchant_normalized} ({l.cycle_days}d)
                  </span>
                  <span className="font-bold tabular-nums text-[#EB5B3C]">
                    +{l.hike_pct}% • {formatINR(l.annualized_leak_inr, 0)}/yr
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
