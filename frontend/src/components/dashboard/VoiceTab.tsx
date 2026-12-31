"use client";

import React, { useState } from "react";
import { CheckCircle2, Mic, MicOff, Send, Sparkles } from "lucide-react";
import type { SafeToSpendData } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface VoiceLogItem {
  merchant_normalized: string;
  category: string;
  amount: number;
}

interface VoiceTabProps {
  safeToSpend: SafeToSpendData;
  voiceLogs: VoiceLogItem[];
  onLogVoice: (transcript: string, lang: "hi-IN" | "en-IN") => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

export default function VoiceTab({
  safeToSpend,
  voiceLogs,
  onLogVoice,
  onNotify,
}: VoiceTabProps) {
  const [voiceLang, setVoiceLang] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [transcript, setTranscript] = useState("auto 60 rupaye aur chai 20");
  const [listening, setListening] = useState(false);
  const [submitting, setSubmitting] = useState(false);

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
        "Web Speech API unavailable in this browser — use the quick chips or text box below.",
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

  async function submitTranscript(textToLog: string) {
    if (!textToLog.trim()) return;
    setSubmitting(true);
    try {
      await onLogVoice(textToLog.trim(), voiceLang);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitTranscript(transcript);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Centered Mic Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Hinglish Voice Cash Logger
            </h3>
            <p className="text-xs text-slate-500">
              ₹0 Browser Web Speech API • Updates DuckDB Safe-to-Spend immediately
            </p>
          </div>
          <select
            aria-label="Voice Language"
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as "hi-IN" | "en-IN")}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
          >
            <option value="hi-IN">Hinglish (hi-IN)</option>
            <option value="en-IN">Indian English (en-IN)</option>
          </select>
        </div>

        {/* Centered Animated Mic Button */}
        <div className="my-8 flex flex-col items-center justify-center">
          <div className="relative flex items-center justify-center">
            {listening && (
              <span className="animate-pulse-ring absolute h-24 w-24 rounded-full bg-rose-400/40" />
            )}
            <button
              type="button"
              onClick={startSpeech}
              className={`relative z-10 flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition ${
                listening
                  ? "bg-[#E11D48] shadow-rose-200"
                  : "bg-[#064E3B] shadow-emerald-200 hover:bg-[#059669]"
              }`}
              aria-label={listening ? "Listening" : "Tap to speak cash spend"}
            >
              {listening ? <MicOff className="h-8 w-8" /> : <Mic className="h-8 w-8" />}
            </button>
          </div>
          <p className="mt-3 text-xs font-semibold text-slate-600">
            {listening
              ? "Listening... speak naturally in Hinglish"
              : "Tap mic or use a quick-tap chip below"}
          </p>

          {/* Quick-tap Hinglish Chips */}
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {[
              { label: "Auto ₹60", text: "auto 60 rupaye" },
              { label: "Chai ₹20", text: "chai 20 rupaye" },
              { label: "Lunch ₹180", text: "lunch 180 rupaye" },
              { label: "Auto 60 + Chai 20", text: "auto 60 rupaye aur chai 20" },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  setTranscript(chip.text);
                  void submitTranscript(chip.text);
                }}
                disabled={submitting}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-[#064E3B] transition hover:bg-emerald-100 disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3 text-[#059669]" />
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Text Fallback Input */}
        <form onSubmit={handleFormSubmit} className="space-y-2.5 border-t border-slate-100 pt-5">
          <label htmlFor="voice-transcript" className="block text-xs font-semibold text-slate-700">
            Transcript / Text Fallback
          </label>
          <div className="flex gap-2">
            <input
              id="voice-transcript"
              type="text"
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="e.g., auto 60 rupaye aur chai 20"
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#059669] focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? "Logging..." : "Log Cash"}
            </button>
          </div>
        </form>
      </div>

      {/* Instant Live Feed */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
        <h3 className="font-display text-base font-bold text-slate-900">
          Live Cash Spend Feed
        </h3>
        <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-[#F8FAFC] p-3.5">
          <div>
            <p className="text-[11px] font-medium text-slate-500">Liquid Cash</p>
            <p className="font-display text-base font-extrabold text-slate-950 tabular-nums">
              {formatINR(safeToSpend.liquid_cash)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500">Daily Safe-to-Spend</p>
            <p className="font-display text-base font-extrabold text-[#059669] tabular-nums">
              {formatINR(safeToSpend.daily_safe_to_spend)}/d
            </p>
          </div>
        </div>

        {voiceLogs.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            No cash expenses logged in this session yet. Tap a chip like{" "}
            <strong className="text-slate-700">Auto ₹60</strong> or submit text to watch DuckDB recalculate live.
          </div>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {voiceLogs.map((item, idx) => (
              <li
                key={idx}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3"
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#059669]" />
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {item.merchant_normalized}
                    </p>
                    <p className="text-[11px] text-slate-500">{item.category} • CASH</p>
                  </div>
                </div>
                <span className="font-display text-sm font-extrabold text-[#E11D48] tabular-nums">
                  -{formatINR(item.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
