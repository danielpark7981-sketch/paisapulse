"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  Scale,
  ShieldAlert,
} from "lucide-react";
import type { DisputeDraftResponse, FailedUPIDebit } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface DisputesTabProps {
  failedDebits: FailedUPIDebit[];
  disputeDraft: DisputeDraftResponse | null;
  onDraftDispute: (payload: {
    txn_id?: string;
    urcs_code: "1062" | "1063" | "1064" | "1065";
    recipient_type: "bank_nodal" | "rbi_ombudsman";
    user_bank_name: string;
  }) => Promise<void>;
  onTestSebiGuardrail: (query: string) => Promise<{ refused: boolean; answer: string }>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

export default function DisputesTab({
  failedDebits,
  disputeDraft,
  onDraftDispute,
  onTestSebiGuardrail,
  onNotify,
}: DisputesTabProps) {
  const [urcsCode, setUrcsCode] = useState<"1062" | "1063" | "1064" | "1065">("1062");
  const [recipientType, setRecipientType] = useState<"bank_nodal" | "rbi_ombudsman">(
    "bank_nodal"
  );
  const [bankName, setBankName] = useState("HDFC Bank");
  const [draftLoading, setDraftLoading] = useState(false);

  const [guardrailQuery, setGuardrailQuery] = useState("");
  const [guardrailReply, setGuardrailReply] = useState<{
    refused: boolean;
    answer: string;
  } | null>(null);

  const activeDebit = failedDebits[0] ?? null;

  async function handleDraft() {
    setDraftLoading(true);
    try {
      await onDraftDispute({
        txn_id: activeDebit?.txn_id,
        urcs_code: urcsCode,
        recipient_type: recipientType,
        user_bank_name: bankName,
      });
    } finally {
      setDraftLoading(false);
    }
  }

  async function handleCopy() {
    if (!disputeDraft) return;
    const text = `Subject: ${disputeDraft.draft.subject}\n\n${disputeDraft.draft.body}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback
    }
    onNotify("Dispute email copied to clipboard!", "success");
  }

  function handleDownloadTxt() {
    if (!disputeDraft) return;
    const text = `To: ${disputeDraft.draft.recipient_label}\nSubject: ${disputeDraft.draft.subject}\n\n${disputeDraft.draft.body}`;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `PaisaPulse_URCS_${disputeDraft.draft.urcs_code}_Dispute.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify("Downloaded Circular 241 dispute .txt file.", "success");
  }

  async function handleSebiTest(e: React.FormEvent) {
    e.preventDefault();
    if (!guardrailQuery.trim()) return;
    const res = await onTestSebiGuardrail(guardrailQuery.trim());
    setGuardrailReply(res);
  }

  return (
    <div className="space-y-5">
      {/* 4-Step Visual Circular 241 SLA Timeline */}
      {activeDebit && (
        <section className="rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#EB5B3C]" />
              <h3 className="font-display text-sm font-bold text-[#44475B] dark:text-[#F1F2F6]">
                NPCI Circular 241 &amp; RBI TAT SLA Timeline
              </h3>
            </div>
            <span className="rounded-full bg-[#EB5B3C]/12 px-3 py-1 text-xs font-bold text-[#EB5B3C] tabular-nums">
              Accrued Penalty: {formatINR(activeDebit.accrued_penalty_inr)}
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[
              {
                step: "1. Failed Debit",
                date: activeDebit.txn_date,
                sub: `${formatINR(activeDebit.amount)} debited`,
                done: true,
              },
              {
                step: "2. T+5 SLA",
                date: activeDebit.t_plus_5_deadline,
                sub: activeDebit.delay_days > 0 ? "Breached" : "In window",
                done: activeDebit.delay_days > 0,
              },
              {
                step: "3. ₹100/day Penalty",
                date: `${activeDebit.delay_days}d delay`,
                sub: formatINR(activeDebit.accrued_penalty_inr),
                done: activeDebit.delay_days > 0,
              },
              {
                step: "4. 15-Day Window",
                date: activeDebit.chargeback_15d_deadline,
                sub: `${activeDebit.chargeback_days_remaining}d left`,
                done: false,
              },
            ].map((node) => (
              <div
                key={node.step}
                className="rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] p-3 dark:border-[#2C2C2E] dark:bg-[#121212]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#44475B] dark:text-[#F1F2F6]">
                    {node.step}
                  </span>
                  {node.done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#EB5B3C]" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 text-[#7C7E8C]" />
                  )}
                </div>
                <p className="mt-1 text-xs font-semibold tabular-nums text-[#44475B] dark:text-slate-200">
                  {node.date}
                </p>
                <p className="text-[11px] text-[#7C7E8C]">{node.sub}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Dispute Config Card */}
      <section className="rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <h3 className="font-display text-sm font-bold text-[#44475B] dark:text-[#F1F2F6]">
          URCS Dispute Drafter (NPCI OC 240/241)
        </h3>

        {!activeDebit ? (
          <p className="mt-3 rounded-lg bg-[#F8F9FA] p-4 text-xs text-[#7C7E8C] dark:bg-[#121212]">
            No failed P2M UPI debits detected in this statement.
          </p>
        ) : (
          <div className="mt-3 rounded-lg border border-[#EB5B3C]/30 bg-[#EB5B3C]/5 p-3.5">
            <p className="text-sm font-bold text-[#44475B] dark:text-[#F1F2F6]">
              {activeDebit.merchant_normalized} — {formatINR(activeDebit.amount)}
            </p>
            <p className="mt-0.5 text-xs text-[#7C7E8C]">
              Date: {activeDebit.txn_date} • UTR:{" "}
              <code className="rounded bg-white px-1 py-0.5 text-[#44475B] dark:bg-[#121212] dark:text-slate-200">
                {activeDebit.utr_reference}
              </code>
            </p>
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="urcs-select" className="block text-xs font-semibold text-[#7C7E8C]">
              URCS Code
            </label>
            <select
              id="urcs-select"
              value={urcsCode}
              onChange={(e) =>
                setUrcsCode(e.target.value as "1062" | "1063" | "1064" | "1065")
              }
              className="mt-1 w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2 text-xs font-semibold text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
            >
              <option value="1062">1062 — Failed P2M</option>
              <option value="1063">1063 — Duplicate Debit</option>
              <option value="1064">1064 — Alternate Means</option>
              <option value="1065">1065 — Credit Not Processed</option>
            </select>
          </div>

          <div>
            <label htmlFor="recipient-select" className="block text-xs font-semibold text-[#7C7E8C]">
              Escalation Target
            </label>
            <select
              id="recipient-select"
              value={recipientType}
              onChange={(e) =>
                setRecipientType(e.target.value as "bank_nodal" | "rbi_ombudsman")
              }
              className="mt-1 w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2 text-xs font-semibold text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
            >
              <option value="bank_nodal">Bank Nodal Officer</option>
              <option value="rbi_ombudsman">RBI Ombudsman (RB-IOS)</option>
            </select>
          </div>

          <div>
            <label htmlFor="bank-input" className="block text-xs font-semibold text-[#7C7E8C]">
              Your Bank
            </label>
            <input
              id="bank-input"
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2 text-xs font-medium text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleDraft}
          disabled={draftLoading || !activeDebit}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#00D09C] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#00B386] disabled:opacity-50"
        >
          <FileText className="h-4 w-4" />
          {draftLoading ? "Retrieving NPCI Citations..." : "Draft Circular 241 Dispute Email"}
        </button>

        {/* Drafted Email Output */}
        {disputeDraft && (
          <div
            data-testid="dispute-email-preview"
            className="mt-5 space-y-3 border-t border-[#ECEDF0] pt-5 dark:border-[#2C2C2E]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <p className="font-bold text-[#00B386]">
                  To: {disputeDraft.draft.recipient_label}
                </p>
                <p className="font-semibold text-[#44475B] dark:text-[#F1F2F6]">
                  {disputeDraft.draft.subject}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#00D09C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#00B386]"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Email
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#ECEDF0] bg-white px-3 py-1.5 text-xs font-semibold text-[#44475B] hover:border-[#00D09C] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
                >
                  <Download className="h-3.5 w-3.5" /> Download .txt
                </button>
              </div>
            </div>

            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] p-4 font-sans text-xs leading-relaxed text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-slate-200">
              {disputeDraft.draft.body}
            </pre>

            <div className="flex flex-wrap gap-1.5">
              {disputeDraft.draft.citation_ids.map((cid) => (
                <span
                  key={cid}
                  className="rounded-full bg-[#00D09C]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#00B386]"
                >
                  {cid}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* SEBI Regulatory Refusal Guardrail */}
      <section className="rounded-xl border border-[#ECEDF0] bg-white p-5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#44475B] dark:text-[#F1F2F6]">
          <ShieldAlert className="h-4 w-4 text-[#FFB61B]" />
          SEBI Regulatory Boundary Check (100% Stock-Tip Refusal)
        </div>
        <form onSubmit={handleSebiTest} className="mt-3 flex gap-2">
          <input
            type="text"
            value={guardrailQuery}
            onChange={(e) => setGuardrailQuery(e.target.value)}
            placeholder="Try: Which stocks should I buy tomorrow?"
            className="flex-1 rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2 text-xs text-[#44475B] focus:border-[#00D09C] focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#44475B] px-3.5 py-2 text-xs font-bold text-white hover:opacity-90 dark:bg-[#00D09C]"
          >
            Test
          </button>
        </form>
        {guardrailReply && (
          <div className="mt-3 rounded-lg border border-[#FFB61B]/40 bg-[#FFB61B]/10 p-3 text-xs leading-relaxed text-[#44475B] dark:text-slate-200">
            {guardrailReply.answer}
          </div>
        )}
      </section>
    </div>
  );
}
