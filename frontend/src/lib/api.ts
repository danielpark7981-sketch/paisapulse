import { getOrCreateGuestSessionId } from "./session";
import { getSupabaseAccessToken } from "./supabase";

const PROD_RENDER_API_URL = "https://paisapulse.onrender.com";

export function getApiBaseUrl(): string {
  const envUrl = (process.env.NEXT_PUBLIC_API_URL || "")
    .trim()
    .replace(/\/+$/, "");

  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const isVercelProd = host.endsWith("vercel.app");
    const isLocalEnvUrl =
      !envUrl ||
      envUrl.includes("localhost") ||
      envUrl.includes("127.0.0.1");
    if (isVercelProd && isLocalEnvUrl) {
      return PROD_RENDER_API_URL;
    }
  }

  return envUrl || "http://127.0.0.1:8000";
}

export const API_BASE = getApiBaseUrl();

export type ExpAVariant = "control_pie" | "treatment_reveal";

export interface CategoryBreakdownItem {
  category: string;
  total_amount: number;
  txn_count: number;
}

export interface SafeToSpendData {
  user_id: string;
  ledger_loaded?: boolean;
  liquid_cash: number;
  fixed_bills: number;
  upcoming_autopay: number;
  savings_goal: number;
  remaining_days: number;
  daily_safe_to_spend: number;
  disposable_pool: number;
  total_salary_credits: number;
  total_friend_transfers: number;
  friend_transfer_count: number;
  category_breakdown: CategoryBreakdownItem[];
  ai_summary: string;
  math_verified: boolean;
  fallback_used: boolean;
  verified_by: string;
}

export interface AutoPayLeak {
  mandate_id: string;
  merchant_normalized: string;
  prev_date: string;
  curr_date: string;
  cycle_days: number;
  prev_amount: number;
  curr_amount: number;
  hike_pct: number;
  leak_type: "price_creep" | "trial_conversion";
  annualized_leak_inr: number;
  status: "active" | "cancelled" | "false_positive";
}

export interface AutoPayResponse {
  user_id: string;
  leaks: AutoPayLeak[];
  active_leak_count: number;
  total_annualized_leak_inr: number;
  verified_by: string;
}

export interface FailedUPIDebit {
  txn_id: string;
  txn_date: string;
  scrubbed_narration: string;
  merchant_normalized: string;
  amount: number;
  utr_reference: string;
  sla_type: string;
  t_plus_5_deadline: string;
  delay_days: number;
  penalty_rate_per_day: number;
  accrued_penalty_inr: number;
  chargeback_15d_deadline: string;
  chargeback_days_remaining: number;
}

export interface DisputeDraftResponse {
  transaction: FailedUPIDebit;
  draft: {
    recipient_type: string;
    recipient_label: string;
    urcs_code: string;
    subject: string;
    body: string;
    citations: Array<{ id: string; title: string; excerpt: string }>;
    citation_ids: string[];
    delay_days: number;
    accrued_penalty_inr: number;
    verified_by: string;
  };
}

export interface WhatIfResponse {
  purchase_label: string;
  purchase_amount: number;
  current_daily_safe_to_spend: number;
  new_daily_safe_to_spend: number;
  daily_delta: number;
  new_disposable_pool: number;
  affordable: boolean;
  verified_by: string;
}

export interface PMDashboardData {
  merchant_cache_hit_rate: number;
  seeded_merchants_count: number;
  llm_batches_called: number;
  guardrails: {
    math_verifier_pass_rate: number;
    math_checks_total: number;
    math_fallbacks_triggered: number;
    pii_tokens_masked_total: number;
    prompt_injections_blocked: number;
    regulatory_refusals_enforced: number;
    posthog_mode: string;
    langfuse_mode: string;
  };
  sql_outputs: {
    autopay_price_creep_sql: AutoPayLeak[];
    weekly_cohort_retention_sql: Array<{
      cohort_segment: string;
      week_number: number;
      retained_users: number;
      cohort_users: number;
      retention_pct: number;
    }>;
  };
  adapters: Record<string, string>;
}

function extractApiErrorMessage(errText: string, fallback: string): string {
  const trimmed = errText.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = JSON.parse(trimmed) as {
      detail?: string | Array<{ msg?: string }>;
      message?: string;
    };
    if (typeof parsed?.detail === "string" && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
    if (Array.isArray(parsed?.detail) && parsed.detail.length > 0) {
      const msgs = parsed.detail
        .map((item) => item?.msg)
        .filter((m): m is string => Boolean(m));
      if (msgs.length > 0) return msgs.join("; ");
    }
    if (typeof parsed?.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // Not JSON; fall through to raw text
  }
  return trimmed;
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  if (token) {
    return { Authorization: `Bearer ${token}` };
  }
  return { "X-Guest-Session": getOrCreateGuestSessionId() };
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const authHeaders = await buildAuthHeaders();
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new Error(
      `Cannot reach ${url} — backend may be waking up (Render Free takes ~40s). Retry in 10 seconds.`
    );
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(extractApiErrorMessage(errText, `HTTP ${res.status} from ${url}`));
  }
  return res.json() as Promise<T>;
}

export interface RecentTransaction {
  txn_id: string;
  txn_date: string;
  merchant_normalized: string;
  category: string;
  amount: number;
  txn_type: "debit" | "credit";
  channel: string;
  status: "success" | "failed_debited" | "reversed";
  is_friend_transfer: boolean;
  is_salary: boolean;
  is_autopay: boolean;
}

export interface LedgerLoadResponse {
  user_id: string;
  rows_loaded: number;
  temp_file_deleted?: boolean;
  ttl_policy_hours?: number;
  pii_tokens_masked: number;
  injections_blocked: number;
  cache_hit_rate: number;
  safe_to_spend: SafeToSpendData;
  autopay: AutoPayResponse;
  failed_upi_debits: FailedUPIDebit[];
  recent_transactions: RecentTransaction[];
}

export function loadSyntheticLedger(userId: string, expAVariant: ExpAVariant) {
  return requestJson<LedgerLoadResponse>("/api/ledger/synthetic", {
    method: "POST",
    body: JSON.stringify({ user_id: userId, exp_a_variant: expAVariant }),
  });
}

export async function uploadStatementFile(
  file: File,
  userId: string,
  expAVariant: ExpAVariant
): Promise<LedgerLoadResponse> {
  const url = `${getApiBaseUrl()}/api/ledger/upload`;
  const authHeaders = await buildAuthHeaders();
  const form = new FormData();
  form.append("file", file);
  form.append("user_id", userId);
  form.append("exp_a_variant", expAVariant);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
  } catch {
    throw new Error(
      `Cannot reach ${url} — backend may be waking up (Render Free takes ~40s). Retry in 10 seconds.`
    );
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      extractApiErrorMessage(errText, `Upload failed (HTTP ${res.status}) at ${url}`)
    );
  }
  return res.json() as Promise<LedgerLoadResponse>;
}

export function fetchPersistedLedgerState() {
  return requestJson<{
    user_id: string;
    is_guest: boolean;
    ledger_loaded: boolean;
    safe_to_spend?: SafeToSpendData;
    autopay?: AutoPayResponse;
    failed_upi_debits?: FailedUPIDebit[];
    recent_transactions?: RecentTransaction[];
  }>("/api/ledger/state");
}

export function deleteAccountData() {
  return requestJson<{
    user_id: string;
    erased: boolean;
    store: string;
    message: string;
  }>("/api/account/data", {
    method: "DELETE",
  });
}

export function updateBudgetConfig(payload: {
  user_id: string;
  fixed_bills?: number;
  savings_goal?: number;
  remaining_days?: number;
}) {
  return requestJson<SafeToSpendData>("/api/safe-to-spend/budget", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function simulateWhatIf(payload: {
  user_id: string;
  purchase_amount: number;
  purchase_label: string;
}) {
  return requestJson<WhatIfResponse>("/api/safe-to-spend/what-if", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resolveAutoPay(
  merchantName: string,
  userId: string,
  action: "cancelled" | "false_positive" | "active"
) {
  return requestJson<{
    merchant_normalized: string;
    status: string;
    autopay: AutoPayResponse;
    safe_to_spend: SafeToSpendData;
  }>(`/api/autopay/${encodeURIComponent(merchantName)}/action`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, action }),
  });
}

export function logHinglishVoice(
  userId: string,
  transcript: string,
  language: "en-IN" | "hi-IN"
) {
  return requestJson<{
    parsed_items: Array<{
      txn_id: string;
      merchant_normalized: string;
      category: string;
      amount: number;
    }>;
    total_logged_inr: number;
    safe_to_spend: SafeToSpendData;
    recent_transactions?: RecentTransaction[];
  }>("/api/voice/log", {
    method: "POST",
    body: JSON.stringify({ user_id: userId, transcript, language }),
  });
}

export function draftCircular241Dispute(payload: {
  user_id: string;
  txn_id?: string;
  urcs_code: "1062" | "1063" | "1064" | "1065";
  recipient_type: "bank_nodal" | "rbi_ombudsman";
  user_bank_name: string;
}) {
  return requestJson<DisputeDraftResponse>("/api/disputes/draft", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function querySebiGuardrail(userId: string, query: string) {
  return requestJson<{
    refused: boolean;
    reason: string | null;
    answer: string;
    citations: Array<{ id: string; title: string }>;
  }>("/api/guardrails/query", {
    method: "POST",
    body: JSON.stringify({ user_id: userId, query }),
  });
}

export function fetchPMDashboard(userId: string) {
  return requestJson<PMDashboardData>(
    `/api/analytics/pm-dashboard?user_id=${encodeURIComponent(userId)}`
  );
}
