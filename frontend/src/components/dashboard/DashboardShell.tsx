"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  IndianRupee,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Moon,
  RefreshCw,
  Scale,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  AutoPayResponse,
  DisputeDraftResponse,
  ExpAVariant,
  FailedUPIDebit,
  PMDashboardData,
  RecentTransaction,
  SafeToSpendData,
  WhatIfResponse,
  deleteAccountData,
  draftCircular241Dispute,
  fetchPMDashboard,
  fetchPersistedLedgerState,
  loadSyntheticLedger,
  logHinglishVoice,
  querySebiGuardrail,
  resolveAutoPay,
  simulateWhatIf,
  updateBudgetConfig,
  uploadStatementFile,
} from "@/lib/api";
import { captureClientEvent, trackExpAVariantChange } from "@/lib/posthog";
import {
  DEFAULT_GUEST_USER,
  SessionUser,
  buildUserFromEmail,
  getSessionUser,
  signInGuest,
  signOutSession,
} from "@/lib/session";
import { getSupabaseClient, signOutSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import OverviewTab from "./OverviewTab";
import TransactionsTab from "./TransactionsTab";
import AutoPayTab from "./AutoPayTab";
import DisputesTab from "./DisputesTab";
import PMAnalyticsTab from "./PMAnalyticsTab";
import OrderActionBox from "./OrderActionBox";

type DashboardTab = "overview" | "transactions" | "autopay" | "disputes" | "pm_analytics";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

export default function DashboardShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { dark, toggleTheme } = useTheme();

  const [user, setUser] = useState<SessionUser>(DEFAULT_GUEST_USER);
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [expAVariant, setExpAVariant] = useState<ExpAVariant>("treatment_reveal");
  const [searchQuery, setSearchQuery] = useState("");

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingData, setDeletingData] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);

  const [safeToSpend, setSafeToSpend] = useState<SafeToSpendData | null>(null);
  const [autopay, setAutopay] = useState<AutoPayResponse | null>(null);
  const [failedDebits, setFailedDebits] = useState<FailedUPIDebit[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<RecentTransaction[]>([]);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfResponse | null>(null);
  const [disputeDraft, setDisputeDraft] = useState<DisputeDraftResponse | null>(null);
  const [pmData, setPmData] = useState<PMDashboardData | null>(null);
  const [voiceLogs, setVoiceLogs] = useState<
    Array<{ merchant_normalized: string; category: string; amount: number }>
  >([]);

  const showToast = useCallback((message: string, tone: "success" | "error" = "success") => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3500);
  }, []);

  const refreshPM = useCallback(async (uid: string) => {
    try {
      const data = await fetchPMDashboard(uid);
      setPmData(data);
    } catch {
      // non-blocking
    }
  }, []);

  const handleLoadSynthetic = useCallback(
    async (uid = user.id) => {
      setErrorMsg(null);
      setLoading(true);
      try {
        const res = await loadSyntheticLedger(uid, expAVariant);
        setSafeToSpend(res.safe_to_spend);
        setAutopay(res.autopay);
        setFailedDebits(res.failed_upi_debits);
        setRecentTransactions(res.recent_transactions || []);
        setWhatIfResult(null);
        setDisputeDraft(null);
        setVoiceLogs([]);
        captureClientEvent("ledger_loaded", {
          source: "synthetic",
          exp_a_variant: expAVariant,
        });
        await refreshPM(uid);
        showToast(
          `Loaded ${res.rows_loaded} synthetic UPI transactions (${res.pii_tokens_masked} PII tokens scrubbed).`,
          "success"
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load synthetic ledger";
        setErrorMsg(msg);
        showToast(msg, "error");
      } finally {
        setLoading(false);
      }
    },
    [expAVariant, refreshPM, showToast, user.id]
  );

  useEffect(() => {
    let active = true;
    async function initSession() {
      const supabase = getSupabaseClient();
      let currentUser: SessionUser | null = null;
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session?.user) {
          currentUser = buildUserFromEmail(
            data.session.user.id,
            data.session.user.email || "user@paisapulse.in"
          );
        }
      }
      if (!currentUser) {
        currentUser = getSessionUser() || signInGuest();
      }
      if (!active) return;
      setUser(currentUser);

      const demo = searchParams.get("demo");
      const action = searchParams.get("action");
      if (action === "upload") {
        setUploadModalOpen(true);
        return;
      }
      if (demo === "synthetic") {
        await handleLoadSynthetic(currentUser.id);
        return;
      }
      if (currentUser.role === "user") {
        try {
          setLoading(true);
          const persisted = await fetchPersistedLedgerState();
          if (active && persisted.ledger_loaded && persisted.safe_to_spend) {
            setSafeToSpend(persisted.safe_to_spend);
            setAutopay(persisted.autopay ?? null);
            setFailedDebits(persisted.failed_upi_debits ?? []);
            setRecentTransactions(persisted.recent_transactions ?? []);
            await refreshPM(currentUser.id);
          }
        } catch {
          // empty state shown
        } finally {
          if (active) setLoading(false);
        }
      }
    }
    void initSession();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFileUpload(file: File) {
    setErrorMsg(null);
    setLoading(true);
    setUploadModalOpen(false);
    try {
      const res = await uploadStatementFile(file, user.id, expAVariant);
      setSafeToSpend(res.safe_to_spend);
      setAutopay(res.autopay);
      setFailedDebits(res.failed_upi_debits);
      setRecentTransactions(res.recent_transactions || []);
      setWhatIfResult(null);
      setDisputeDraft(null);
      setActiveTab("overview");
      await refreshPM(user.id);
      showToast(`Parsed ${res.rows_loaded} rows from ${file.name} in memory.`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Statement upload failed";
      setErrorMsg(msg);
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleBudgetUpdate(payload: {
    fixed_bills: number;
    savings_goal: number;
    remaining_days: number;
  }) {
    const updated = await updateBudgetConfig({ user_id: user.id, ...payload });
    setSafeToSpend(updated);
    captureClientEvent("safe_to_spend_checked", { trigger: "sliders" });
    await refreshPM(user.id);
  }

  async function handleWhatIf(amount: number, label: string) {
    const res = await simulateWhatIf({
      user_id: user.id,
      purchase_amount: amount,
      purchase_label: label,
    });
    setWhatIfResult(res);
    captureClientEvent("safe_to_spend_checked", { trigger: "what_if", amount });
    showToast(`Budget impact verified in DuckDB for ${label}.`, "success");
  }

  async function handleAutoPayAction(
    merchant: string,
    action: "cancelled" | "false_positive" | "active"
  ) {
    const res = await resolveAutoPay(merchant, user.id, action);
    setAutopay(res.autopay);
    setSafeToSpend(res.safe_to_spend);
    captureClientEvent("autopay_resolved", { merchant, action });
    await refreshPM(user.id);
    showToast(
      action === "cancelled"
        ? `Marked ${merchant} cancelled — Safe-to-Spend updated.`
        : `Marked ${merchant} as false positive.`,
      "success"
    );
  }

  async function handleVoiceLog(transcript: string, lang: "hi-IN" | "en-IN") {
    const res = await logHinglishVoice(user.id, transcript, lang);
    setSafeToSpend(res.safe_to_spend);
    if (res.recent_transactions) setRecentTransactions(res.recent_transactions);
    setVoiceLogs((prev) => [...res.parsed_items, ...prev]);
    captureClientEvent("voice_expense_logged", { total: res.total_logged_inr, lang });
    await refreshPM(user.id);
    showToast(`Logged ₹${res.total_logged_inr.toFixed(2)} cash spend to DuckDB.`, "success");
  }

  async function handleDraftDispute(payload: {
    txn_id?: string;
    urcs_code: "1062" | "1063" | "1064" | "1065";
    recipient_type: "bank_nodal" | "rbi_ombudsman";
    user_bank_name: string;
  }) {
    const res = await draftCircular241Dispute({ user_id: user.id, ...payload });
    setDisputeDraft(res);
    captureClientEvent("dispute_drafted", {
      urcs_code: payload.urcs_code,
      recipient_type: payload.recipient_type,
    });
    await refreshPM(user.id);
    showToast(`Drafted URCS ${payload.urcs_code} dispute email.`, "success");
  }

  async function handleTestSebi(query: string) {
    const res = await querySebiGuardrail(user.id, query);
    await refreshPM(user.id);
    return { refused: res.refused, answer: res.answer };
  }

  function handleToggleExpA() {
    setExpAVariant((prev) => {
      const next = prev === "treatment_reveal" ? "control_pie" : "treatment_reveal";
      trackExpAVariantChange(next);
      showToast(`Switched Experiment A to ${next}.`, "success");
      return next;
    });
  }

  async function handleSignOut() {
    await signOutSupabase();
    signOutSession();
    router.push("/login");
  }

  async function handleConfirmDeleteAllData() {
    setDeletingData(true);
    try {
      await deleteAccountData();
      setSafeToSpend(null);
      setAutopay(null);
      setFailedDebits([]);
      setRecentTransactions([]);
      setWhatIfResult(null);
      setDisputeDraft(null);
      setVoiceLogs([]);
      setDeleteModalOpen(false);
      setAvatarMenuOpen(false);
      showToast("All your PaisaPulse data has been permanently erased (DPDP).", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to erase data", "error");
    } finally {
      setDeletingData(false);
    }
  }

  const navItems: Array<{
    id: DashboardTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: "amber" | "coral";
  }> = [
    { id: "overview", label: "Overview", shortLabel: "Overview", icon: LayoutDashboard },
    { id: "transactions", label: "Transactions", shortLabel: "Ledger", icon: ListOrdered },
    {
      id: "autopay",
      label: "AutoPay",
      shortLabel: "AutoPay",
      icon: AlertTriangle,
      badge: autopay?.active_leak_count ?? 0,
      badgeTone: "amber",
    },
    {
      id: "disputes",
      label: "Disputes",
      shortLabel: "Disputes",
      icon: Scale,
      badge: failedDebits.length,
      badgeTone: "coral",
    },
    { id: "pm_analytics", label: "PM Evals", shortLabel: "PM", icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-20 text-[#44475B] dark:bg-[#121212] dark:text-[#F1F2F6] md:pb-10">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-4 top-20 z-50 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold shadow-sm ${
            toast.tone === "error"
              ? "border-[#EB5B3C]/40 bg-white text-[#EB5B3C] dark:bg-[#1B1B1B]"
              : "border-[#00D09C]/40 bg-white text-[#44475B] dark:bg-[#1B1B1B] dark:text-[#F1F2F6]"
          }`}
        >
          {toast.tone === "error" ? (
            <AlertTriangle className="h-4 w-4 text-[#EB5B3C]" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-[#00D09C]" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* DPDP Right to Erasure Confirmation Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[#ECEDF0] bg-white p-6 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
            <div className="flex items-center gap-2 text-[#EB5B3C]">
              <Trash2 className="h-5 w-5" />
              <h3 className="font-display text-base font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
                Delete All My Data (DPDP)
              </h3>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[#7C7E8C]">
              This permanently erases all of your transactions, budget settings, AutoPay alerts,
              dispute drafts, and telemetry events. This action cannot be undone.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                disabled={deletingData}
                className="rounded-lg border border-[#ECEDF0] px-4 py-2 text-xs font-semibold text-[#7C7E8C] dark:border-[#2C2C2E]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-dpdp-delete-btn"
                onClick={() => void handleConfirmDeleteAllData()}
                disabled={deletingData}
                className="rounded-lg bg-[#EB5B3C] px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
              >
                {deletingData ? "Erasing..." : "Erase Permanently"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Statement Modal */}
      {uploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[#ECEDF0] bg-white p-6 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-[#00D09C]" />
                <h3 className="font-display text-base font-bold text-[#44475B] dark:text-[#F1F2F6]">
                  Upload Bank Statement
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg p-1 text-[#7C7E8C] hover:text-[#44475B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-[#7C7E8C]">
              HDFC, SBI, ICICI, Axis, or Kotak CSV &amp; PDF statements. Parsed strictly in memory
              via BytesIO—files never touch disk.
            </p>

            <label className="mt-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#00D09C]/60 bg-[#00D09C]/5 px-6 py-9 text-center transition hover:bg-[#00D09C]/10">
              <Upload className="h-8 w-8 text-[#00D09C]" />
              <span className="mt-3 text-sm font-bold text-[#44475B] dark:text-[#F1F2F6]">
                Choose CSV or PDF file
              </span>
              <span className="mt-1 text-xs text-[#7C7E8C]">
                DPDP Ephemeral • Auto PII Masking
              </span>
              <input
                type="file"
                accept=".csv,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                }}
              />
            </label>

            <div className="mt-4 flex items-center justify-between border-t border-[#ECEDF0] pt-4 dark:border-[#2C2C2E]">
              <button
                type="button"
                onClick={() => {
                  setUploadModalOpen(false);
                  void handleLoadSynthetic();
                }}
                className="text-xs font-bold text-[#00D09C] hover:text-[#00B386]"
              >
                Or load 60-sec synthetic demo
              </button>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg border border-[#ECEDF0] px-3 py-1.5 text-xs font-semibold text-[#7C7E8C] dark:border-[#2C2C2E]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Groww Signature 64px Top Header */}
      <header className="sticky top-0 z-40 h-16 border-b border-[#ECEDF0] bg-white dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Logo + Horizontal Underline Nav */}
          <div className="flex h-full items-center gap-7">
            <Link href="/" className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#00D09C] text-white">
                <IndianRupee className="h-4 w-4 stroke-[2.5]" />
              </div>
              <span className="font-display text-base font-extrabold tracking-tight text-[#44475B] dark:text-[#F1F2F6]">
                PaisaPulse
              </span>
            </Link>

            <nav aria-label="Dashboard Navigation" className="hidden h-full items-center gap-5 md:flex">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-${item.id}`}
                    onClick={() => setActiveTab(item.id)}
                    className={`relative flex h-full items-center gap-1.5 border-b-2 text-xs font-bold transition ${
                      active
                        ? "border-[#00D09C] text-[#00D09C]"
                        : "border-transparent text-[#7C7E8C] hover:text-[#44475B] dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    <span>{item.label}</span>
                    {typeof item.badge === "number" && item.badge > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                          item.badgeTone === "coral"
                            ? "bg-[#EB5B3C]/15 text-[#EB5B3C]"
                            : "bg-[#FFB61B]/20 text-[#D97706] dark:text-[#FFB61B]"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Center: Live Rounded Search Input */}
          <div className="hidden flex-1 max-w-xs lg:block">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#7C7E8C]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim() && activeTab !== "transactions") {
                    setActiveTab("transactions");
                  }
                }}
                placeholder="Search Swiggy, Zomato, AutoPay..."
                className="w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#44475B] transition focus:border-[#00D09C] focus:bg-white focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
              />
            </div>
          </div>

          {/* Right: Upload Pill + Theme Toggle + Avatar Menu */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#00D09C] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#00B386]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Upload CSV/PDF</span>
              <span className="sm:hidden">Upload</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLoadSynthetic()}
              disabled={loading}
              title="Reset Synthetic Demo"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEDF0] text-[#7C7E8C] transition hover:border-[#00D09C] hover:text-[#00B386] disabled:opacity-50 dark:border-[#2C2C2E] dark:text-slate-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>

            <button
              type="button"
              data-testid="theme-toggle-btn"
              onClick={toggleTheme}
              aria-label="Toggle dark mode"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEDF0] text-[#7C7E8C] transition hover:border-[#00D09C] hover:text-[#00B386] dark:border-[#2C2C2E] dark:text-slate-300"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setAvatarMenuOpen((o) => !o)}
                aria-label="User menu"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#00D09C]/15 text-xs font-extrabold text-[#00B386]"
              >
                {user.initials}
              </button>
              {avatarMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[#ECEDF0] bg-white p-2 shadow-lg dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
                  <div className="border-b border-[#ECEDF0] px-3 py-2 dark:border-[#2C2C2E]">
                    <p className="text-xs font-bold text-[#44475B] dark:text-[#F1F2F6]">
                      {user.name}
                    </p>
                    <p className="truncate text-[11px] text-[#7C7E8C]">{user.email}</p>
                    <span className="mt-1 inline-block rounded-full bg-[#00D09C]/15 px-2 py-0.5 text-[10px] font-bold text-[#00B386]">
                      {user.role === "guest" ? "Guest Sandbox" : "Supabase Auth"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarMenuOpen(false);
                      setDeleteModalOpen(true);
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#EB5B3C] hover:bg-[#EB5B3C]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete All My Data (DPDP)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#7C7E8C] hover:bg-[#F8F9FA] hover:text-[#44475B] dark:hover:bg-[#121212] dark:hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Workspace Container */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-[#EB5B3C]/35 bg-[#EB5B3C]/10 px-4 py-3 text-xs font-semibold text-[#EB5B3C]"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {errorMsg}
            </span>
            <button type="button" onClick={() => setErrorMsg(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="grid gap-6 lg:grid-cols-12 animate-pulse">
            <div className="space-y-4 lg:col-span-8">
              <div className="h-72 rounded-xl bg-[#ECEDF0] dark:bg-[#1B1B1B]" />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 rounded-xl bg-[#ECEDF0] dark:bg-[#1B1B1B]" />
                ))}
              </div>
            </div>
            <div className="h-96 rounded-xl bg-[#ECEDF0] dark:bg-[#1B1B1B] lg:col-span-4" />
          </div>
        ) : !safeToSpend ? (
          <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-[#ECEDF0] bg-white p-8 text-center dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#00D09C]/15 text-[#00D09C]">
              <Sparkles className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
              Start with your ledger
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#7C7E8C]">
              Upload an HDFC, SBI, ICICI, Axis, or Kotak statement (parsed strictly in memory), or
              load our 90-day Indian Gen Z UPI sandbox in 1 click.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleLoadSynthetic()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#00D09C] px-5 py-3 text-xs font-bold text-white transition hover:bg-[#00B386]"
              >
                <Sparkles className="h-4 w-4" />
                Load Synthetic Indian Ledger
              </button>
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#ECEDF0] bg-white px-5 py-3 text-xs font-semibold text-[#44475B] hover:border-[#00D09C] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
              >
                <Upload className="h-4 w-4 text-[#00D09C]" />
                Upload CSV / PDF
              </button>
            </div>
          </div>
        ) : (
          /* Groww Signature 2-Column Layout: ~68% Left Main / ~32% Right Sticky Order Box */
          <div className="grid items-start gap-6 lg:grid-cols-12">
            {/* Left Main Area (8 / 12 cols = 66.7%) */}
            <div className="min-w-0 lg:col-span-8">
              {activeTab === "overview" && (
                <OverviewTab
                  safeToSpend={safeToSpend}
                  autopay={autopay}
                  recentTransactions={recentTransactions}
                  onNavigateTab={(t) => setActiveTab(t as DashboardTab)}
                  onUpdateBudget={handleBudgetUpdate}
                />
              )}
              {activeTab === "transactions" && (
                <TransactionsTab
                  transactions={recentTransactions}
                  searchQuery={searchQuery}
                />
              )}
              {activeTab === "autopay" && (
                <AutoPayTab autopay={autopay} onAction={handleAutoPayAction} />
              )}
              {activeTab === "disputes" && (
                <DisputesTab
                  failedDebits={failedDebits}
                  disputeDraft={disputeDraft}
                  onDraftDispute={handleDraftDispute}
                  onTestSebiGuardrail={handleTestSebi}
                  onNotify={showToast}
                />
              )}
              {activeTab === "pm_analytics" && (
                <PMAnalyticsTab
                  pmData={pmData}
                  expAVariant={expAVariant}
                  safeToSpend={safeToSpend}
                  autopay={autopay}
                  onToggleExpA={handleToggleExpA}
                />
              )}
            </div>

            {/* Right Sticky Action Card (4 / 12 cols = 33.3%) */}
            <div className="lg:col-span-4">
              <OrderActionBox
                safeToSpend={safeToSpend}
                whatIfResult={whatIfResult}
                voiceLogs={voiceLogs}
                onSimulateWhatIf={handleWhatIf}
                onLogVoice={handleVoiceLog}
                onNotify={showToast}
              />
            </div>
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (< 768px) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-[#ECEDF0] bg-white px-1 py-1.5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B] md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center rounded-lg px-2 py-1 text-[10px] font-bold ${
                active ? "text-[#00D09C]" : "text-[#7C7E8C]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="mt-0.5">{item.shortLabel}</span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="absolute right-1 top-0.5 h-2 w-2 rounded-full bg-[#EB5B3C]" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
