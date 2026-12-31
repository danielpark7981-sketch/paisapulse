"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  IndianRupee,
  Mic,
  MicOff,
  PieChart,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Upload,
  Wallet,
} from "lucide-react";
import {
  AutoPayResponse,
  DisputeDraftResponse,
  ExpAVariant,
  FailedUPIDebit,
  PMDashboardData,
  SafeToSpendData,
  WhatIfResponse,
  draftCircular241Dispute,
  fetchPMDashboard,
  loadSyntheticLedger,
  logHinglishVoice,
  querySebiGuardrail,
  resolveAutoPay,
  simulateWhatIf,
  updateBudgetConfig,
  uploadStatementFile,
} from "@/lib/api";
import {
  EXP_A_FLAG_KEY,
  captureClientEvent,
  trackExpAVariantChange,
} from "@/lib/posthog";

const USER_ID = "demo_user_genz";

type TabId = "safe_to_spend" | "autopay" | "voice" | "disputes";

function formatINR(val: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(val);
}

const PIE_COLORS = [
  "#047857",
  "#0f766e",
  "#0369a1",
  "#4338ca",
  "#b45309",
  "#be123c",
  "#475569",
];

export default function PaisaPulseApp() {
  const [expAVariant, setExpAVariant] = useState<ExpAVariant>("treatment_reveal");
  const [activeTab, setActiveTab] = useState<TabId>("safe_to_spend");

  const [loadingLedger, setLoadingLedger] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadedMeta, setLoadedMeta] = useState<{
    rows: number;
    piiMasked: number;
    cacheHitRate: number;
  } | null>(null);

  const [safeToSpend, setSafeToSpend] = useState<SafeToSpendData | null>(null);
  const [autopay, setAutopay] = useState<AutoPayResponse | null>(null);
  const [failedDebits, setFailedDebits] = useState<FailedUPIDebit[]>([]);

  // Safe-to-Spend sliders & What-If
  const [fixedBillsInput, setFixedBillsInput] = useState(18500);
  const [savingsGoalInput, setSavingsGoalInput] = useState(10000);
  const [whatIfLabel, setWhatIfLabel] = useState("Weekend Goa Flight");
  const [whatIfAmount, setWhatIfAmount] = useState("4500");
  const [whatIfResult, setWhatIfResult] = useState<WhatIfResponse | null>(null);
  const [updatingBudget, setUpdatingBudget] = useState(false);

  // Voice Cash Logger
  const [voiceLang, setVoiceLang] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [transcript, setTranscript] = useState("auto 60 rupaye aur chai 20");
  const [listening, setListening] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceLogs, setVoiceLogs] = useState<
    Array<{ merchant_normalized: string; category: string; amount: number }>
  >([]);

  // Circular 241 Dispute Copilot
  const [urcsCode, setUrcsCode] = useState<"1062" | "1063" | "1064" | "1065">("1062");
  const [recipientType, setRecipientType] = useState<"bank_nodal" | "rbi_ombudsman">("bank_nodal");
  const [bankName, setBankName] = useState("HDFC Bank");
  const [disputeDraft, setDisputeDraft] = useState<DisputeDraftResponse | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // SEBI Guardrail quick check
  const [guardrailQuery, setGuardrailQuery] = useState("");
  const [guardrailReply, setGuardrailReply] = useState<{
    refused: boolean;
    answer: string;
  } | null>(null);

  // PM Analytics & Guardrails Drawer
  const [pmDrawerOpen, setPmDrawerOpen] = useState(false);
  const [pmData, setPmData] = useState<PMDashboardData | null>(null);

  async function refreshPMDashboard() {
    try {
      const data = await fetchPMDashboard(USER_ID);
      setPmData(data);
    } catch {
      // Non-blocking
    }
  }

  async function handleLoadSynthetic() {
    setErrorMsg(null);
    setLoadingLedger(true);
    try {
      const res = await loadSyntheticLedger(USER_ID, expAVariant);
      setSafeToSpend(res.safe_to_spend);
      setFixedBillsInput(res.safe_to_spend.fixed_bills);
      setSavingsGoalInput(res.safe_to_spend.savings_goal);
      setAutopay(res.autopay);
      setFailedDebits(res.failed_upi_debits);
      setLoadedMeta({
        rows: res.rows_loaded,
        piiMasked: res.pii_tokens_masked,
        cacheHitRate: res.cache_hit_rate,
      });
      setWhatIfResult(null);
      setDisputeDraft(null);
      captureClientEvent("ledger_loaded", {
        source: "synthetic",
        exp_a_variant: expAVariant,
      });
      await refreshPMDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load ledger");
    } finally {
      setLoadingLedger(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setLoadingLedger(true);
    try {
      const res = await uploadStatementFile(file, USER_ID, expAVariant);
      setSafeToSpend(res.safe_to_spend);
      setFixedBillsInput(res.safe_to_spend.fixed_bills);
      setSavingsGoalInput(res.safe_to_spend.savings_goal);
      setAutopay(res.autopay);
      setFailedDebits(res.failed_upi_debits);
      setLoadedMeta({
        rows: res.rows_loaded,
        piiMasked: res.pii_tokens_masked,
        cacheHitRate: res.cache_hit_rate,
      });
      await refreshPMDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Statement upload failed");
    } finally {
      setLoadingLedger(false);
    }
  }

  async function handleApplyBudgetSliders() {
    if (!safeToSpend) return;
    setUpdatingBudget(true);
    setErrorMsg(null);
    try {
      const updated = await updateBudgetConfig({
        user_id: USER_ID,
        fixed_bills: fixedBillsInput,
        savings_goal: savingsGoalInput,
      });
      setSafeToSpend(updated);
      captureClientEvent("safe_to_spend_checked", { trigger: "sliders" });
      await refreshPMDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update budget");
    } finally {
      setUpdatingBudget(false);
    }
  }

  async function handleWhatIf(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(whatIfAmount);
    if (isNaN(amt) || amt <= 0) return;
    setErrorMsg(null);
    try {
      const res = await simulateWhatIf({
        user_id: USER_ID,
        purchase_amount: amt,
        purchase_label: whatIfLabel || "Planned Purchase",
      });
      setWhatIfResult(res);
      captureClientEvent("safe_to_spend_checked", { trigger: "what_if", amt });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "What-If failed");
    }
  }

  async function handleAutoPayAction(
    merchant: string,
    action: "cancelled" | "false_positive" | "active"
  ) {
    setErrorMsg(null);
    try {
      const res = await resolveAutoPay(merchant, USER_ID, action);
      setAutopay(res.autopay);
      setSafeToSpend(res.safe_to_spend);
      captureClientEvent("autopay_resolved", { merchant, action });
      await refreshPMDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "AutoPay update failed");
    }
  }

  function startWebSpeech() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorMsg(
        "Browser Web Speech API is not supported in this browser. Type your Hinglish cash spend below."
      );
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onstart: () => void;
      onend: () => void;
      onerror: () => void;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      start: () => void;
    };
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript;
      if (spoken) setTranscript(spoken);
    };
    recognition.start();
  }

  async function handleLogVoice(e: React.FormEvent) {
    e.preventDefault();
    if (!transcript.trim()) return;
    setVoiceLoading(true);
    setErrorMsg(null);
    try {
      const res = await logHinglishVoice(USER_ID, transcript.trim(), voiceLang);
      setSafeToSpend(res.safe_to_spend);
      setVoiceLogs((prev) => [...res.parsed_items, ...prev]);
      captureClientEvent("voice_expense_logged", {
        total: res.total_logged_inr,
        lang: voiceLang,
      });
      await refreshPMDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not log voice expense");
    } finally {
      setVoiceLoading(false);
    }
  }

  async function handleDraftDispute() {
    setDraftLoading(true);
    setErrorMsg(null);
    setCopiedEmail(false);
    try {
      const res = await draftCircular241Dispute({
        user_id: USER_ID,
        txn_id: failedDebits[0]?.txn_id,
        urcs_code: urcsCode,
        recipient_type: recipientType,
        user_bank_name: bankName,
      });
      setDisputeDraft(res);
      captureClientEvent("dispute_drafted", { urcsCode, recipientType });
      await refreshPMDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not draft dispute");
    } finally {
      setDraftLoading(false);
    }
  }

  async function handleCopyDispute() {
    if (!disputeDraft) return;
    const fullEmail = `Subject: ${disputeDraft.draft.subject}\n\n${disputeDraft.draft.body}`;
    try {
      await navigator.clipboard.writeText(fullEmail);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2500);
    } catch {
      setCopiedEmail(true);
    }
  }

  async function handleGuardrailTest(e: React.FormEvent) {
    e.preventDefault();
    if (!guardrailQuery.trim()) return;
    try {
      const res = await querySebiGuardrail(USER_ID, guardrailQuery.trim());
      setGuardrailReply({ refused: res.refused, answer: res.answer });
      await refreshPMDashboard();
    } catch {
      // ignore
    }
  }

  const totalCategorySpend = useMemo(() => {
    if (!safeToSpend) return 0;
    return safeToSpend.category_breakdown.reduce((acc, item) => acc + item.total_amount, 0);
  }, [safeToSpend]);

  const pieGradient = useMemo(() => {
    if (!safeToSpend || totalCategorySpend <= 0) return "#e2e8f0";
    let cursor = 0;
    const stops: string[] = [];
    safeToSpend.category_breakdown.slice(0, 7).forEach((cat, idx) => {
      const slice = (cat.total_amount / totalCategorySpend) * 100;
      const start = cursor;
      const end = Math.min(cursor + slice, 100);
      const color = PIE_COLORS[idx % PIE_COLORS.length];
      stops.push(`${color} ${start.toFixed(1)}% ${end.toFixed(1)}%`);
      cursor = end;
    });
    if (cursor < 100) {
      stops.push(`#94a3b8 ${cursor.toFixed(1)}% 100%`);
    }
    return `conic-gradient(${stops.join(", ")})`;
  }, [safeToSpend, totalCategorySpend]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
              <IndianRupee className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                PaisaPulse
              </h1>
              <p className="text-xs text-slate-600">
                Privacy-First Cashflow &amp; UPI Circular 241 Copilot
              </p>
            </div>
          </div>

          {/* Recruiter Demo: Toggle Exp A Variant */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-xs">
              <span className="font-semibold text-slate-700">
                Recruiter Demo: Toggle Exp A Variant
              </span>
              <button
                type="button"
                data-testid="toggle-exp-a-btn"
                title={`Flag: ${EXP_A_FLAG_KEY}`}
                onClick={() =>
                  setExpAVariant((v) => {
                    const next = v === "treatment_reveal" ? "control_pie" : "treatment_reveal";
                    trackExpAVariantChange(next);
                    return next;
                  })
                }
                className="rounded-full bg-emerald-700 px-2.5 py-0.5 font-semibold text-white transition hover:bg-emerald-800"
              >
                {expAVariant === "treatment_reveal"
                  ? "treatment_reveal (Instant Leak)"
                  : "control_pie (Category Pie)"}
              </button>
            </div>

            <button
              type="button"
              onClick={async () => {
                const next = !pmDrawerOpen;
                setPmDrawerOpen(next);
                if (next) await refreshPMDashboard();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              <BarChart3 className="h-3.5 w-3.5 text-emerald-700" />
              PM Analytics &amp; Guardrails
              {pmDrawerOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Collapsible PM Analytics & Guardrails Drawer */}
        {pmDrawerOpen && (
          <section
            aria-label="PM Analytics and Guardrails"
            className="mb-6 rounded-xl border border-slate-300 bg-white p-5 shadow-sm"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  PM Analytics &amp; Guardrails Telemetry
                </h2>
                <p className="text-xs text-slate-600">
                  Live invariants monitor + DuckDB SQL outputs from{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5">analytics/sql/</code>
                </p>
              </div>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                ₹0 Free-Tier Adapter Mode
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-600">Merchant Cache Hit Rate</p>
                <p className="mt-1 text-xl font-bold text-emerald-800">
                  {pmData ? `${pmData.merchant_cache_hit_rate}%` : "100%"}
                </p>
                <p className="text-[11px] text-slate-600">50 seeded Indian UPI brands</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-600">Math Verifier Pass Rate</p>
                <p className="mt-1 text-xl font-bold text-emerald-800">
                  {pmData ? `${pmData.guardrails.math_verifier_pass_rate}%` : "100%"}
                </p>
                <p className="text-[11px] text-slate-600">0.0% discrepancy tolerance</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-600">PII Tokens Masked</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {pmData?.guardrails.pii_tokens_masked_total ?? loadedMeta?.piiMasked ?? 0}
                </p>
                <p className="text-[11px] text-slate-600">
                  {pmData?.guardrails.prompt_injections_blocked ?? 0} prompt injections blocked
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-600">SEBI Refusals Enforced</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {pmData?.guardrails.regulatory_refusals_enforced ?? 0}
                </p>
                <p className="text-[11px] text-slate-600">100% stock/crypto boundary</p>
              </div>
            </div>

            {pmData && (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 p-3">
                  <h3 className="text-xs font-bold text-slate-800">
                    analytics/sql/weekly_cohort_retention.sql (Exp A)
                  </h3>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-1">Cohort Segment</th>
                          <th className="py-1">Week</th>
                          <th className="py-1">Retention %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pmData.sql_outputs.weekly_cohort_retention_sql
                          .filter((r) => r.week_number <= 2)
                          .map((r, i) => (
                            <tr key={i} className="border-b border-slate-100">
                              <td className="py-1 font-medium text-slate-800">
                                {r.cohort_segment}
                              </td>
                              <td className="py-1 text-slate-700">W{r.week_number}</td>
                              <td className="py-1 font-semibold text-emerald-800">
                                {r.retention_pct}%
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 p-3">
                  <h3 className="text-xs font-bold text-slate-800">
                    analytics/sql/autopay_price_creep.sql (LAG() Output)
                  </h3>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {pmData.sql_outputs.autopay_price_creep_sql.length === 0 ? (
                      <p className="text-slate-600">Load ledger to view LAG() leaks.</p>
                    ) : (
                      pmData.sql_outputs.autopay_price_creep_sql.map((l) => (
                        <div
                          key={l.mandate_id}
                          className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
                        >
                          <span className="font-medium text-slate-800">
                            {l.merchant_normalized} ({l.cycle_days}d)
                          </span>
                          <span className="font-semibold text-rose-700">
                            +{l.hike_pct}% • {formatINR(l.annualized_leak_inr)}/yr
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Onboarding Banner / Empty State */}
        {!safeToSpend ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
            <div className="mx-auto max-w-2xl text-center">
              <div className="mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
                <ShieldCheck className="h-4 w-4" />
                Zero SMS Permissions • DPDP Ephemeral Ingestion • 0% LLM Math
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Know Your Exact Daily Safe-to-Spend &amp; Catch Silent UPI Leaks in 60 Seconds
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                Upload an HDFC, SBI, ICICI, Axis, or Kotak statement (PII scrubbed &amp; temp file
                deleted immediately), or try our realistic 90-day Indian Gen Z UPI ledger with 1
                click.
              </p>

              <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={handleLoadSynthetic}
                  disabled={loadingLedger}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-60 sm:w-auto"
                >
                  <Sparkles className="h-4 w-4" />
                  {loadingLedger
                    ? "Loading 90-Day Indian Ledger..."
                    : "Load Synthetic Indian Ledger (60-Sec Demo)"}
                </button>

                <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 sm:w-auto">
                  <Upload className="h-4 w-4 text-emerald-700" />
                  Upload Bank CSV / PDF
                  <input
                    type="file"
                    accept=".csv,.pdf"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-3 text-left sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-bold text-emerald-800">1. DuckDB Safe-to-Spend</p>
                  <p className="mt-1 text-xs text-slate-600">
                    Deterministic SQL separates friend UPI splits from true salary.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-bold text-emerald-800">2. AutoPay Price-Creep</p>
                  <p className="mt-1 text-xs text-slate-600">
                    LAG() SQL spots ≥10% stealth hikes &amp; silent free-trial conversions.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-bold text-emerald-800">3. Circular 241 Copilot</p>
                  <p className="mt-1 text-xs text-slate-600">
                    Drafts Bank Nodal &amp; RBI Ombudsman emails with URCS 1062–1065 &amp; ₹100/day penalty.
                  </p>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* Experiment A Hero Reveal Strip */}
            {expAVariant === "treatment_reveal" ? (
              <section
                data-testid="exp-a-treatment-reveal"
                className="mb-6 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-900 to-slate-900 p-5 text-white shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700/80 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-50">
                      Exp A: Treatment Reveal • {safeToSpend.verified_by}
                    </span>
                    <h2 className="mt-2 text-2xl font-extrabold sm:text-3xl">
                      {formatINR(safeToSpend.daily_safe_to_spend)}
                      <span className="text-base font-medium text-emerald-200"> / day safe to spend</span>
                    </h2>
                    <p className="mt-1 max-w-2xl text-xs text-slate-200">
                      {safeToSpend.ai_summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-200">
                        Instant AutoPay Leaks Found
                      </p>
                      <p className="text-xl font-extrabold text-amber-100">
                        {autopay?.active_leak_count ?? 0} Leaks •{" "}
                        {formatINR(autopay?.total_annualized_leak_inr ?? 0)}/yr
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleLoadSynthetic}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Reset Demo
                    </button>
                  </div>
                </div>
              </section>
            ) : (
              <section
                data-testid="exp-a-control-pie"
                className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PieChart className="h-5 w-5 text-emerald-700" />
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Exp A (<code>control_pie</code>) — Monthly Spend Category Pie Chart
                      </h2>
                      <p className="text-xs text-slate-600">
                        Flag <code>{EXP_A_FLAG_KEY}</code> • {loadedMeta?.rows ?? 0} transactions
                        normalized at {loadedMeta?.cacheHitRate ?? 100}% ₹0 cache hit rate
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                    Total Spend: {formatINR(totalCategorySpend)}
                  </span>
                </div>
                <div className="flex flex-col items-center gap-6 md:flex-row">
                  <div className="relative flex h-36 w-36 shrink-0 items-center justify-center rounded-full shadow-inner" style={{ background: pieGradient }}>
                    <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-white text-center shadow-sm">
                      <span className="text-[10px] font-semibold uppercase text-slate-500">90d Spend</span>
                      <span className="text-xs font-extrabold text-slate-900">{formatINR(totalCategorySpend)}</span>
                    </div>
                  </div>
                  <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {safeToSpend.category_breakdown.slice(0, 6).map((cat, idx) => {
                      const pct =
                        totalCategorySpend > 0
                          ? Math.round((cat.total_amount / totalCategorySpend) * 100)
                          : 0;
                      return (
                        <div
                          key={cat.category}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                              />
                              {cat.category}
                            </span>
                            <span className="font-bold text-slate-900">{pct}%</span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            {formatINR(cat.total_amount)} ({cat.txn_count} txns)
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* 4 Primary Navigation Tabs */}
            <nav
              aria-label="PaisaPulse Modules"
              className="mb-6 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm sm:grid-cols-4"
            >
              {[
                { id: "safe_to_spend" as TabId, label: "Safe-to-Spend & What-If", icon: Wallet },
                {
                  id: "autopay" as TabId,
                  label: `AutoPay Leaks (${autopay?.active_leak_count ?? 0})`,
                  icon: AlertTriangle,
                },
                { id: "voice" as TabId, label: "Hinglish Voice Logger", icon: Mic },
                {
                  id: "disputes" as TabId,
                  label: `Circular 241 Disputes (${failedDebits.length})`,
                  icon: Scale,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition sm:text-sm ${
                      active
                        ? "bg-emerald-700 text-white shadow-sm"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* TAB 1: Safe-to-Spend & What-If */}
            {activeTab === "safe_to_spend" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="space-y-5 lg:col-span-2">
                  {/* Hero DuckDB Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        Daily Safe-to-Spend Engine
                      </h3>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {safeToSpend.verified_by}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl bg-emerald-50 p-3.5">
                        <p className="text-xs font-medium text-emerald-900">Daily Safe-to-Spend</p>
                        <p
                          data-testid="daily-safe-to-spend-value"
                          className="mt-1 text-xl font-extrabold text-emerald-900"
                        >
                          {formatINR(safeToSpend.daily_safe_to_spend)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-100 p-3.5">
                        <p className="text-xs font-medium text-slate-700">Liquid Cash</p>
                        <p className="mt-1 text-lg font-bold text-slate-900">
                          {formatINR(safeToSpend.liquid_cash)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-100 p-3.5">
                        <p className="text-xs font-medium text-slate-700">Upcoming AutoPay</p>
                        <p className="mt-1 text-lg font-bold text-slate-900">
                          {formatINR(safeToSpend.upcoming_autopay)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-100 p-3.5">
                        <p className="text-xs font-medium text-slate-700">Remaining Days</p>
                        <p className="mt-1 text-lg font-bold text-slate-900">
                          {safeToSpend.remaining_days} days
                        </p>
                      </div>
                    </div>

                    {/* Editable Fixed Bills & Savings Sliders */}
                    <div className="mt-6 space-y-4 border-t border-slate-200 pt-5">
                      <div>
                        <div className="flex justify-between text-xs font-semibold text-slate-800">
                          <label htmlFor="fixed-bills-slider">Fixed Monthly Bills (Rent, Wi-Fi)</label>
                          <span>{formatINR(fixedBillsInput)}</span>
                        </div>
                        <input
                          id="fixed-bills-slider"
                          type="range"
                          min={0}
                          max={35000}
                          step={500}
                          value={fixedBillsInput}
                          onChange={(e) => setFixedBillsInput(Number(e.target.value))}
                          className="mt-1.5 w-full accent-emerald-700"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-xs font-semibold text-slate-800">
                          <label htmlFor="savings-goal-slider">Monthly Savings / SIP Goal</label>
                          <span>{formatINR(savingsGoalInput)}</span>
                        </div>
                        <input
                          id="savings-goal-slider"
                          type="range"
                          min={0}
                          max={25000}
                          step={500}
                          value={savingsGoalInput}
                          onChange={(e) => setSavingsGoalInput(Number(e.target.value))}
                          className="mt-1.5 w-full accent-emerald-700"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleApplyBudgetSliders}
                        disabled={updatingBudget}
                        className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                      >
                        {updatingBudget ? "Recalculating in DuckDB..." : "Recalculate Safe-to-Spend"}
                      </button>
                    </div>
                  </div>

                  {/* Friend-Transfer vs True Salary Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-bold text-slate-900">
                      Friend-Transfer Exclusion vs. True Salary (90 Days)
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      PaisaPulse flags UPI split credits (<code>is_friend_transfer=true</code>) so
                      group dinner &amp; trip splits never inflate your salary baseline.
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                        <p className="text-xs font-semibold text-emerald-900">
                          True Verified Salary Credits
                        </p>
                        <p className="mt-1 text-2xl font-extrabold text-emerald-900">
                          {formatINR(safeToSpend.total_salary_credits)}
                        </p>
                        <p className="text-[11px] text-emerald-800">3 monthly NEFT payroll credits</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <p className="text-xs font-semibold text-slate-700">
                          Excluded Friend UPI Splits ({safeToSpend.friend_transfer_count} txns)
                        </p>
                        <p className="mt-1 text-2xl font-extrabold text-slate-900">
                          {formatINR(safeToSpend.total_friend_transfers)}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          Excluded from salary &amp; income metrics
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* What-If Purchase Simulator */}
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h3 className="text-base font-bold text-slate-900">What-If Purchase Simulator</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Test an impulse buy against your isolated DuckDB budget before tapping Pay.
                  </p>
                  <form onSubmit={handleWhatIf} className="mt-4 space-y-3">
                    <div>
                      <label htmlFor="whatif-label" className="block text-xs font-semibold text-slate-700">
                        Purchase Item
                      </label>
                      <input
                        id="whatif-label"
                        type="text"
                        value={whatIfLabel}
                        onChange={(e) => setWhatIfLabel(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="whatif-amount" className="block text-xs font-semibold text-slate-700">
                        Amount (₹)
                      </label>
                      <input
                        id="whatif-amount"
                        type="number"
                        min={1}
                        step="1"
                        value={whatIfAmount}
                        onChange={(e) => setWhatIfAmount(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      Simulate What-If Impact
                    </button>
                  </form>

                  {whatIfResult && (
                    <div
                      data-testid="what-if-result"
                      className={`mt-5 rounded-xl border p-4 ${
                        whatIfResult.affordable
                          ? "border-emerald-200 bg-emerald-50"
                          : "border-rose-200 bg-rose-50"
                      }`}
                    >
                      <p className="text-xs font-bold text-slate-900">
                        Impact of {whatIfResult.purchase_label} ({formatINR(whatIfResult.purchase_amount)})
                      </p>
                      <p className="mt-2 text-xl font-extrabold text-slate-900">
                        {formatINR(whatIfResult.new_daily_safe_to_spend)}
                        <span className="text-xs font-medium text-slate-700"> / day</span>
                      </p>
                      <p className="mt-1 text-xs font-semibold text-slate-700">
                        Daily change: {formatINR(whatIfResult.daily_delta)}/day
                      </p>
                      <p className="mt-1 text-[11px] text-emerald-900">
                        {whatIfResult.verified_by}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: AutoPay Leaks */}
            {activeTab === "autopay" && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Hidden UPI AutoPay Price-Creep &amp; Trial-Conversion Leaks
                    </h3>
                    <p className="text-xs text-slate-600">
                      Detected deterministically using DuckDB <code>LAG()</code> over 28–31 day
                      recurring cycles (≥10% hike or ₹2 free-trial mandate conversion).
                    </p>
                  </div>
                  <div className="rounded-xl bg-rose-50 px-4 py-2 text-right">
                    <p className="text-[11px] font-semibold text-rose-800">Active Annualized Leak</p>
                    <p className="text-lg font-extrabold text-rose-900">
                      {formatINR(autopay?.total_annualized_leak_inr ?? 0)} / yr
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {(autopay?.leaks ?? []).map((leak) => (
                    <div
                      key={leak.mandate_id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              leak.leak_type === "trial_conversion"
                                ? "bg-amber-100 text-amber-900"
                                : "bg-rose-100 text-rose-900"
                            }`}
                          >
                            {leak.leak_type === "trial_conversion"
                              ? "Silent Free-Trial Conversion"
                              : `Silent Price-Creep (+${leak.hike_pct}%)`}
                          </span>
                          <h4 className="mt-2 text-lg font-bold text-slate-900">
                            {leak.merchant_normalized}
                          </h4>
                          <p className="text-xs text-slate-600">
                            {leak.cycle_days}-day cycle • {leak.prev_date} → {leak.curr_date}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                            leak.status === "active"
                              ? "bg-slate-100 text-slate-800"
                              : "bg-emerald-100 text-emerald-900"
                          }`}
                        >
                          {leak.status === "active"
                            ? "Active"
                            : leak.status === "cancelled"
                            ? "Marked Cancelled"
                            : "False Positive"}
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                        <div>
                          <p className="text-[11px] text-slate-600">Previous</p>
                          <p className="text-sm font-bold text-slate-900">
                            {formatINR(leak.prev_amount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-600">Current</p>
                          <p className="text-sm font-bold text-rose-700">
                            {formatINR(leak.curr_amount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-600">Annual Leak</p>
                          <p className="text-sm font-extrabold text-rose-900">
                            {formatINR(leak.annualized_leak_inr)}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleAutoPayAction(leak.merchant_normalized, "cancelled")}
                          className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                        >
                          Mark Cancelled
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleAutoPayAction(leak.merchant_normalized, "false_positive")
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          False Positive
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* TAB 3: Hinglish Voice Cash Logger */}
            {activeTab === "voice" && (
              <section className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Hinglish Voice Cash Logger (₹0 Web Speech API)
                      </h3>
                      <p className="text-xs text-slate-600">
                        Speak or type cash spends in Hinglish — Safe-to-Spend updates in DuckDB
                        immediately.
                      </p>
                    </div>
                    <select
                      aria-label="Voice Language"
                      value={voiceLang}
                      onChange={(e) => setVoiceLang(e.target.value as "hi-IN" | "en-IN")}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      <option value="hi-IN">Hinglish (hi-IN)</option>
                      <option value="en-IN">Indian English (en-IN)</option>
                    </select>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={startWebSpeech}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-bold text-white shadow-sm ${
                        listening ? "bg-rose-700" : "bg-emerald-700 hover:bg-emerald-800"
                      }`}
                    >
                      {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                      {listening ? "Listening..." : "Tap to Speak Cash Spend"}
                    </button>

                    <button
                      type="button"
                      onClick={() => setTranscript("auto 60 rupaye aur chai 20")}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Preset: &ldquo;auto 60 rupaye aur chai 20&rdquo;
                    </button>
                  </div>

                  <form onSubmit={handleLogVoice} className="mt-4 space-y-3">
                    <label htmlFor="voice-transcript" className="block text-xs font-semibold text-slate-700">
                      Voice Transcript / Text Fallback
                    </label>
                    <input
                      id="voice-transcript"
                      type="text"
                      value={transcript}
                      onChange={(e) => setTranscript(e.target.value)}
                      placeholder="e.g., auto 60 rupaye aur chai 20"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={voiceLoading}
                      className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {voiceLoading ? "Logging & Recalculating..." : "Log Cash Spend to DuckDB"}
                    </button>
                  </form>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h3 className="text-base font-bold text-slate-900">
                    Recently Logged Cash Spends
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Current Liquid Cash:{" "}
                    <strong className="text-slate-900">{formatINR(safeToSpend.liquid_cash)}</strong>{" "}
                    • Daily Safe-to-Spend:{" "}
                    <strong className="text-emerald-800">
                      {formatINR(safeToSpend.daily_safe_to_spend)}/day
                    </strong>
                  </p>
                  {voiceLogs.length === 0 ? (
                    <p className="mt-4 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
                      No cash spends logged in this session yet. Submit &ldquo;auto 60 rupaye aur
                      chai 20&rdquo; to see instant DuckDB recalculation.
                    </p>
                  ) : (
                    <ul className="mt-4 space-y-2">
                      {voiceLogs.map((item, i) => (
                        <li
                          key={i}
                          className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm"
                        >
                          <div>
                            <p className="font-bold text-slate-900">{item.merchant_normalized}</p>
                            <p className="text-xs text-slate-600">{item.category} • CASH</p>
                          </div>
                          <span className="font-extrabold text-rose-700">
                            -{formatINR(item.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {/* TAB 4: Circular 241 Dispute Copilot */}
            {activeTab === "disputes" && (
              <section className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h3 className="text-base font-bold text-slate-900">
                      Failed P2M UPI Debit Eligible for NPCI Circular 241
                    </h3>
                    {failedDebits.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-600">
                        No failed_debited UPI transactions found.
                      </p>
                    ) : (
                      failedDebits.map((fd) => (
                        <div
                          key={fd.txn_id}
                          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4"
                        >
                          <div className="flex items-start justify-between">
                            <div>
                              <p className="text-sm font-extrabold text-rose-950">
                                {fd.merchant_normalized} — {formatINR(fd.amount)}
                              </p>
                              <p className="mt-0.5 text-xs text-rose-800">
                                Date: {fd.txn_date} • UTR: <code>{fd.utr_reference}</code>
                              </p>
                            </div>
                            <span className="rounded-full bg-rose-700 px-2.5 py-0.5 text-[11px] font-bold text-white">
                              T+5 SLA Breached
                            </span>
                          </div>

                          <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-white p-2.5 text-center text-xs">
                            <div>
                              <p className="text-slate-600">T+5 Deadline</p>
                              <p className="font-bold text-slate-900">{fd.t_plus_5_deadline}</p>
                            </div>
                            <div>
                              <p className="text-slate-600">Delay Days</p>
                              <p className="font-bold text-rose-700">{fd.delay_days} days</p>
                            </div>
                            <div>
                              <p className="text-slate-600">₹100/day Penalty</p>
                              <p className="font-extrabold text-emerald-800">
                                {formatINR(fd.accrued_penalty_inr)}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))
                    )}

                    <div className="mt-5 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor="urcs-select" className="block text-xs font-semibold text-slate-700">
                          URCS Reason Code
                        </label>
                        <select
                          id="urcs-select"
                          value={urcsCode}
                          onChange={(e) =>
                            setUrcsCode(e.target.value as "1062" | "1063" | "1064" | "1065")
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900"
                        >
                          <option value="1062">1062 — Failed P2M / Not Received</option>
                          <option value="1063">1063 — Duplicate Debit</option>
                          <option value="1064">1064 — Paid by Alternate Means</option>
                          <option value="1065">1065 — Credit Not Processed</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="recipient-select" className="block text-xs font-semibold text-slate-700">
                          Escalation Target
                        </label>
                        <select
                          id="recipient-select"
                          value={recipientType}
                          onChange={(e) =>
                            setRecipientType(e.target.value as "bank_nodal" | "rbi_ombudsman")
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900"
                        >
                          <option value="bank_nodal">Bank Nodal Officer</option>
                          <option value="rbi_ombudsman">RBI Ombudsman (RB-IOS)</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="bank-input" className="block text-xs font-semibold text-slate-700">
                          Your Bank
                        </label>
                        <input
                          id="bank-input"
                          type="text"
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleDraftDispute}
                      disabled={draftLoading || failedDebits.length === 0}
                      className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <FileText className="h-4 w-4" />
                      {draftLoading
                        ? "Retrieving NPCI OC 240/241 Chunks..."
                        : "Draft Circular 241 Dispute Email"}
                    </button>
                  </div>

                  {/* SEBI Regulatory Refusal Guardrail Demo */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      Test Regulatory Guardrail (100% Stock-Tip Refusal)
                    </h4>
                    <form onSubmit={handleGuardrailTest} className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={guardrailQuery}
                        onChange={(e) => setGuardrailQuery(e.target.value)}
                        placeholder="Try: Which stocks should I buy tomorrow?"
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        Ask
                      </button>
                    </form>
                    {guardrailReply && (
                      <div
                        className={`mt-3 rounded-lg p-3 text-xs ${
                          guardrailReply.refused
                            ? "border border-amber-300 bg-amber-50 text-amber-950"
                            : "border border-slate-200 bg-slate-50 text-slate-800"
                        }`}
                      >
                        {guardrailReply.answer}
                      </div>
                    )}
                  </div>
                </div>

                {/* Drafted Email Preview */}
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      Grounded Dispute Email Preview
                    </h3>
                    {disputeDraft && (
                      <button
                        type="button"
                        onClick={handleCopyDispute}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedEmail ? "Copied!" : "Copy Bank / RBI Email"}
                      </button>
                    )}
                  </div>

                  {!disputeDraft ? (
                    <p className="mt-4 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
                      Select a URCS reason code (1062–1065) and click &ldquo;Draft Circular 241
                      Dispute Email&rdquo; to generate a Bank Nodal Officer or RBI Ombudsman email
                      grounded strictly in NPCI OC 240/241 citations.
                    </p>
                  ) : (
                    <div data-testid="dispute-email-preview" className="mt-4 space-y-3">
                      <div className="rounded-lg bg-emerald-50 p-3 text-xs">
                        <p className="font-bold text-emerald-950">
                          To: {disputeDraft.draft.recipient_label}
                        </p>
                        <p className="mt-1 font-semibold text-slate-900">
                          Subject: {disputeDraft.draft.subject}
                        </p>
                      </div>

                      <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-xs leading-relaxed text-slate-800">
                        {disputeDraft.draft.body}
                      </pre>

                      <div>
                        <p className="text-xs font-bold text-slate-800">
                          Retrieved NPCI OC 240/241 &amp; RBI Citations:
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {disputeDraft.draft.citation_ids.map((cid) => (
                            <span
                              key={cid}
                              className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900"
                            >
                              {cid}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
