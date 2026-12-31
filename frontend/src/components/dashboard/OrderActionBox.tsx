"use client";

import React, { useState } from "react";
import { CheckCircle2, Mic, MicOff, Send, Sparkles } from "lucide-react";
import type { SafeToSpendData, WhatIfResponse } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface VoiceLogItem {
  merchant_normalized: string;
  category: string;
  amount: number;
}

interface OrderActionBoxProps {
  safeToSpend: SafeToSpendData;
  whatIfResult: WhatIfResponse | null;
  voiceLogs: VoiceLogItem[];
  onSimulateWhatIf: (amount: number, label: string) => Promise<void>;
  onLogVoice: (transcript: string, lang: "hi-IN" | "en-IN") => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

export default function OrderActionBox({
  safeToSpend,
  whatIfResult,
  voiceLogs,
  onSimulateWhatIf,
  onLogVoice,
  onNotify,
}: OrderActionBoxProps) {
  const [boxTab, setBoxTab] = useState<"what_if" | "voice">("what_if");

  // What-If state
  const [itemLabel, setItemLabel] = useState("Weekend Goa Flight");
  const [itemAmount, setItemAmount] = useState("4500");
  const [simLoading, setSimLoading] = useState(false);

  // Voice / Cash Log state
  const [voiceLang, setVoiceLang] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [transcript, setTranscript] = useState("auto 60 rupaye aur chai 20");
  const [listening, setListening] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);

  async function handleWhatIfSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(itemAmount);
    if (isNaN(amt) || amt <= 0) return;
    setSimLoading(true);
    try {
      await onSimulateWhatIf(amt, itemLabel || "Planned Purchase");
    } finally {
      setSimLoading(false);
    }
  }

  function startSpeech() {
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      onNotify(
        "Web Speech API unavailable in this browser — tap a quick chip or type below.",
        "error"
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
      onresult: (ev: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void;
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

  async function submitVoice(textToLog: string) {
    if (!textToLog.trim()) return;
    setVoiceLoading(true);
    try {
      await onLogVoice(textToLog.trim(), voiceLang);
    } finally {
      setVoiceLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#ECEDF0] bg-white dark:border-[#2C2C2E] dark:bg-[#1B1B1B] lg:sticky lg:top-[84px]">
      {/* Groww-Style Underline Tabs */}
      <div className="grid grid-cols-2 border-b border-[#ECEDF0] px-5 pt-2 dark:border-[#2C2C2E]">
        <button
          type="button"
          data-testid="orderbox-tab-whatif"
          onClick={() => setBoxTab("what_if")}
          className={`border-b-2 pb-3 pt-2 text-xs font-bold uppercase tracking-wide transition ${
            boxTab === "what_if"
              ? "border-[#00D09C] text-[#00D09C]"
              : "border-transparent text-[#7C7E8C] hover:text-[#44475B] dark:text-slate-400"
          }`}
        >
          What-If Buy
        </button>
        <button
          type="button"
          data-testid="orderbox-tab-voice"
          onClick={() => setBoxTab("voice")}
          className={`border-b-2 pb-3 pt-2 text-xs font-bold uppercase tracking-wide transition ${
            boxTab === "voice"
              ? "border-[#00D09C] text-[#00D09C]"
              : "border-transparent text-[#7C7E8C] hover:text-[#44475B] dark:text-slate-400"
          }`}
        >
          Voice / Cash Log
        </button>
      </div>

      {/* Tab Body */}
      <div className="p-5">
        {boxTab === "what_if" ? (
          <div>
            <p className="text-xs text-[#7C7E8C] dark:text-slate-400">
              Test any purchase against your DuckDB Safe-to-Spend before paying.
            </p>

            <form onSubmit={handleWhatIfSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="order-whatif-item"
                  className="block text-xs font-semibold text-[#7C7E8C] dark:text-slate-400"
                >
                  Purchase Item
                </label>
                <input
                  id="order-whatif-item"
                  type="text"
                  value={itemLabel}
                  onChange={(e) => setItemLabel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2.5 text-sm font-medium text-[#44475B] focus:border-[#00D09C] focus:bg-white focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="order-whatif-amt"
                    className="text-xs font-semibold text-[#7C7E8C] dark:text-slate-400"
                  >
                    Amount (₹)
                  </label>
                  <span className="text-[11px] font-medium text-[#7C7E8C] tabular-nums">
                    Pool: {formatINR(safeToSpend.disposable_pool, 0)}
                  </span>
                </div>
                <input
                  id="order-whatif-amt"
                  type="number"
                  min={1}
                  step="1"
                  value={itemAmount}
                  onChange={(e) => setItemAmount(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2.5 text-sm font-bold tabular-nums text-[#44475B] focus:border-[#00D09C] focus:bg-white focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "₹2,000", amt: "2000", name: "Dinner Outing" },
                  { label: "₹4,500", amt: "4500", name: "Weekend Goa Flight" },
                  { label: "₹8,000", amt: "8000", name: "Running Shoes" },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setItemAmount(chip.amt);
                      setItemLabel(chip.name);
                    }}
                    className="rounded-md border border-[#ECEDF0] bg-[#F8F9FA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#7C7E8C] transition hover:border-[#00D09C] hover:text-[#00B386] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-slate-300"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={simLoading}
                className="w-full rounded-lg bg-[#00D09C] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#00B386] disabled:opacity-60"
              >
                {simLoading ? "Checking in DuckDB..." : "Check Budget Impact"}
              </button>
            </form>

            {whatIfResult && (
              <div
                data-testid="what-if-result"
                className="mt-5 rounded-xl border border-[#ECEDF0] bg-[#F8F9FA] p-4 dark:border-[#2C2C2E] dark:bg-[#121212]"
              >
                <p className="text-xs font-bold text-[#44475B] dark:text-[#F1F2F6]">
                  {whatIfResult.purchase_label} ({formatINR(whatIfResult.purchase_amount, 0)})
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[#ECEDF0] bg-white p-2.5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
                    <p className="text-[10px] font-semibold uppercase text-[#7C7E8C]">Before</p>
                    <p className="mt-0.5 font-display text-sm font-bold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                      {formatINR(whatIfResult.current_daily_safe_to_spend)}/d
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#ECEDF0] bg-white p-2.5 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
                    <p className="text-[10px] font-semibold uppercase text-[#7C7E8C]">After</p>
                    <p
                      className={`mt-0.5 font-display text-sm font-extrabold tabular-nums ${
                        whatIfResult.affordable ? "text-[#00B386]" : "text-[#EB5B3C]"
                      }`}
                    >
                      {formatINR(whatIfResult.new_daily_safe_to_spend)}/d
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs font-semibold">
                  <span className="text-[#7C7E8C]">Daily Impact</span>
                  <span className="font-bold text-[#EB5B3C] tabular-nums">
                    {formatINR(whatIfResult.daily_delta)} / day
                  </span>
                </div>
                <p className="mt-1.5 text-[10px] font-semibold text-[#00B386]">
                  {whatIfResult.verified_by}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#7C7E8C] dark:text-slate-400">
                Hinglish cash spends (₹0 Web Speech)
              </p>
              <select
                aria-label="Voice Language"
                value={voiceLang}
                onChange={(e) => setVoiceLang(e.target.value as "hi-IN" | "en-IN")}
                className="rounded-md border border-[#ECEDF0] bg-[#F8F9FA] px-2 py-1 text-[11px] font-semibold text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-slate-200"
              >
                <option value="hi-IN">hi-IN</option>
                <option value="en-IN">en-IN</option>
              </select>
            </div>

            {/* Centered Mint Mic Button */}
            <div className="my-5 flex flex-col items-center">
              <div className="relative flex items-center justify-center">
                {listening && (
                  <span className="animate-pulse-ring absolute h-20 w-20 rounded-full bg-[#00D09C]/35" />
                )}
                <button
                  type="button"
                  onClick={startSpeech}
                  aria-label={listening ? "Listening" : "Speak Hinglish cash expense"}
                  className={`relative z-10 flex h-16 w-16 items-center justify-center rounded-full text-white transition ${
                    listening ? "bg-[#EB5B3C]" : "bg-[#00D09C] hover:bg-[#00B386]"
                  }`}
                >
                  {listening ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
                </button>
              </div>
              <p className="mt-2.5 text-[11px] font-medium text-[#7C7E8C]">
                {listening ? "Listening..." : "Tap mic or quick-log chip"}
              </p>
            </div>

            {/* Quick-Tap Hinglish Pills */}
            <div className="flex flex-wrap justify-center gap-1.5">
              {[
                { label: "Auto ₹60", text: "auto 60 rupaye" },
                { label: "Chai ₹20", text: "chai 20 rupaye" },
                { label: "Lunch ₹180", text: "lunch 180 rupaye" },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={voiceLoading}
                  onClick={() => {
                    setTranscript(chip.text);
                    void submitVoice(chip.text);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-1 text-xs font-semibold text-[#44475B] transition hover:border-[#00D09C] hover:text-[#00B386] disabled:opacity-50 dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-slate-200"
                >
                  <Sparkles className="h-3 w-3 text-[#00D09C]" />
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Text Fallback */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitVoice(transcript);
              }}
              className="mt-4 space-y-2.5"
            >
              <input
                id="order-voice-input"
                type="text"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="auto 60 rupaye aur chai 20"
                className="w-full rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-3 py-2.5 text-xs font-medium text-[#44475B] focus:border-[#00D09C] focus:bg-white focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
              />
              <button
                type="submit"
                disabled={voiceLoading}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#00D09C] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#00B386] disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {voiceLoading ? "Logging to DuckDB..." : "Log Cash Expense"}
              </button>
            </form>

            {/* Logged Cash Feed */}
            {voiceLogs.length > 0 && (
              <div className="mt-4 border-t border-[#ECEDF0] pt-3 dark:border-[#2C2C2E]">
                <p className="text-[11px] font-semibold text-[#7C7E8C]">Logged this session</p>
                <ul className="mt-2 space-y-1.5">
                  {voiceLogs.slice(0, 4).map((v, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between rounded-lg bg-[#F8F9FA] px-3 py-2 text-xs dark:bg-[#121212]"
                    >
                      <span className="flex items-center gap-1.5 font-medium text-[#44475B] dark:text-[#F1F2F6]">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#00D09C]" />
                        {v.merchant_normalized}
                      </span>
                      <span className="font-bold text-[#EB5B3C] tabular-nums">
                        -{formatINR(v.amount, 0)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
