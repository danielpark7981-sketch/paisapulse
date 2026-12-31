"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  IndianRupee,
  Mic,
  Moon,
  Scale,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { signInGuest } from "@/lib/session";
import { useTheme } from "@/lib/theme";

export default function LandingPage() {
  const router = useRouter();
  const { dark, toggleTheme } = useTheme();

  function launchGuestSandbox() {
    signInGuest();
    router.push("/dashboard?demo=synthetic");
  }

  return (
    <div className="min-h-screen bg-white text-[#44475B] dark:bg-[#121212] dark:text-[#F1F2F6]">
      {/* Clean 64px Top Navbar */}
      <header className="sticky top-0 z-40 h-16 border-b border-[#ECEDF0] bg-white/95 backdrop-blur dark:border-[#2C2C2E] dark:bg-[#1B1B1B]/95">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00D09C] text-white">
              <IndianRupee className="h-5 w-5 stroke-[2.5]" />
            </div>
            <span className="font-display text-lg font-extrabold tracking-tight text-[#44475B] dark:text-[#F1F2F6]">
              PaisaPulse
            </span>
          </Link>

          <nav className="hidden items-center gap-8 text-sm font-medium text-[#7C7E8C] md:flex dark:text-slate-400">
            <a href="#features" className="transition hover:text-[#44475B] dark:hover:text-white">
              Features
            </a>
            <a href="#how-it-works" className="transition hover:text-[#44475B] dark:hover:text-white">
              How it Works
            </a>
            <a href="#pricing" className="transition hover:text-[#44475B] dark:hover:text-white">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#ECEDF0] text-[#7C7E8C] transition hover:text-[#44475B] dark:border-[#2C2C2E] dark:text-slate-300 dark:hover:text-white"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              href="/login"
              className="inline-flex items-center rounded-lg bg-[#00D09C] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#00B386]"
            >
              Login / Register
            </Link>
          </div>
        </div>
      </header>

      {/* Airy Centered Groww Hero */}
      <section className="mx-auto max-w-5xl px-4 pb-16 pt-16 text-center sm:px-6 sm:pt-24">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#ECEDF0] bg-[#F8F9FA] px-3.5 py-1.5 text-xs font-semibold text-[#44475B] dark:border-[#2C2C2E] dark:bg-[#1B1B1B] dark:text-slate-200">
          <span className="h-2 w-2 rounded-full bg-[#00D09C]" />
          DPDP 2025 Privacy-First • Zero SMS Permissions
        </div>

        <h1 className="mx-auto mt-6 max-w-3xl font-display text-4xl font-extrabold leading-[1.12] tracking-tight text-[#44475B] sm:text-6xl dark:text-[#F1F2F6]">
          Built for a Smarter,{" "}
          <span className="text-[#00D09C]">Leak-Free</span> UPI Life.
        </h1>

        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[#7C7E8C] sm:text-lg dark:text-slate-400">
          Upload any HDFC, SBI, ICICI, Axis, or Kotak statement in memory. Get your exact
          DuckDB Daily Safe-to-Spend, catch silent AutoPay hikes, and draft NPCI Circular 241
          dispute emails—in 60 seconds.
        </p>

        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/signup"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#00D09C] px-7 py-3.5 text-sm font-bold text-white transition hover:bg-[#00B386] sm:w-auto"
          >
            Get Started Free
            <ArrowRight className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={launchGuestSandbox}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#ECEDF0] bg-white px-7 py-3.5 text-sm font-semibold text-[#44475B] transition hover:border-[#00D09C] hover:text-[#00B386] sm:w-auto dark:border-[#2C2C2E] dark:bg-[#1B1B1B] dark:text-[#F1F2F6]"
          >
            <Sparkles className="h-4 w-4 text-[#00D09C]" />
            Try 60-Sec Guest Sandbox
          </button>
        </div>

        {/* Clean Product Preview Mockup Card */}
        <div className="mx-auto mt-14 max-w-4xl rounded-2xl border border-[#ECEDF0] bg-white p-6 text-left dark:border-[#2C2C2E] dark:bg-[#1B1B1B] sm:p-8">
          <div className="grid gap-6 md:grid-cols-12">
            {/* Left Metric + Smooth Mint Trend SVG */}
            <div className="md:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#7C7E8C]">
                  Daily Safe-to-Spend
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#00D09C]/10 px-2.5 py-1 text-[11px] font-bold text-[#00B386]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Verified by DuckDB • 0% LLM Math
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-display text-4xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                  ₹8,507.13
                </span>
                <span className="text-sm font-medium text-[#7C7E8C]">/ day</span>
              </div>

              {/* Clean Minimalist Mint Chart Preview */}
              <div className="mt-5 h-28 w-full overflow-hidden rounded-xl border border-[#ECEDF0] bg-[#F8F9FA] p-3 dark:border-[#2C2C2E] dark:bg-[#121212]">
                <svg viewBox="0 0 400 80" className="h-full w-full" preserveAspectRatio="none">
                  <path
                    d="M0,62 C50,55 95,48 140,52 C190,56 230,30 285,34 C330,38 365,18 400,14 L400,80 L0,80 Z"
                    fill="#00D09C"
                    fillOpacity="0.12"
                  />
                  <path
                    d="M0,62 C50,55 95,48 140,52 C190,56 230,30 285,34 C330,38 365,18 400,14"
                    fill="none"
                    stroke="#00D09C"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </div>

            {/* Right Mini Alert Summary */}
            <div className="flex flex-col justify-between gap-3 md:col-span-4">
              <div className="rounded-xl border border-[#ECEDF0] bg-[#F8F9FA] p-4 dark:border-[#2C2C2E] dark:bg-[#121212]">
                <p className="text-[11px] font-semibold text-[#7C7E8C]">Liquid Cash</p>
                <p className="mt-1 font-display text-xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                  ₹1,51,624.00
                </p>
                <p className="mt-0.5 text-[11px] text-[#00B386]">Friend splits excluded</p>
              </div>

              <div className="rounded-xl border border-[#FFB61B]/40 bg-[#FFB61B]/10 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#44475B] dark:text-[#F1F2F6]">
                  <AlertTriangle className="h-3.5 w-3.5 text-[#FFB61B]" />
                  2 AutoPay Leaks Found
                </div>
                <p className="mt-1 text-[11px] text-[#7C7E8C] tabular-nums dark:text-slate-300">
                  Cult.fit +20.01% • ₹11,388/yr saved
                </p>
              </div>

              <div className="rounded-xl border border-[#EB5B3C]/35 bg-[#EB5B3C]/10 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#EB5B3C]">
                  <Scale className="h-3.5 w-3.5" />
                  1 Circular 241 Dispute
                </div>
                <p className="mt-1 text-[11px] text-[#7C7E8C] tabular-nums dark:text-slate-300">
                  URCS 1062 • ₹100/day RBI penalty
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Crisp Trust Metrics Strip */}
      <section className="border-y border-[#ECEDF0] bg-[#F8F9FA] py-8 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <div className="mx-auto grid max-w-5xl grid-cols-2 gap-6 px-4 text-center sm:px-6 md:grid-cols-4">
          {[
            { value: "0% LLM Math", label: "Deterministic DuckDB SQL" },
            { value: "Zero SMS Access", label: "In-memory statement parsing" },
            { value: "DPDP 2025", label: "1-Click Right to Erasure" },
            { value: "NPCI OC 241", label: "URCS 1062–1065 + ₹100/day" },
          ].map((stat) => (
            <div key={stat.value}>
              <p className="font-display text-lg font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
                {stat.value}
              </p>
              <p className="mt-1 text-xs text-[#7C7E8C] dark:text-slate-400">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3 Minimalist Feature Cards */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div id="features" className="max-w-xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#00D09C]">
            How It Works
          </p>
          <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[#44475B] dark:text-[#F1F2F6]">
            Zero clutter. Pure cashflow clarity.
          </h2>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            {
              icon: FileSpreadsheet,
              title: "In-Memory CSV & PDF Parsing",
              desc: "Drop HDFC, SBI, ICICI, Axis, or Kotak statements. PII (PAN, phone, account #, VPA) is masked before any AI step—raw files never touch disk.",
            },
            {
              icon: Mic,
              title: "Safe-to-Spend & Hinglish Cash Log",
              desc: "DuckDB separates friend UPI splits from true salary, detects >=10% AutoPay hikes via LAG(), and logs Hinglish voice spends instantly.",
            },
            {
              icon: Scale,
              title: "NPCI Circular 241 Dispute Copilot",
              desc: "Identifies failed P2M UPI debits past RBI's T+5 SLA, calculates ₹100/day statutory compensation, and drafts Nodal & Ombudsman emails.",
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="rounded-xl border border-[#ECEDF0] bg-white p-6 transition hover:border-[#00D09C] dark:border-[#2C2C2E] dark:bg-[#1B1B1B]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#00D09C]/10 text-[#00D09C]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-base font-bold text-[#44475B] dark:text-[#F1F2F6]">
                  {card.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#7C7E8C] dark:text-slate-400">
                  {card.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Free vs Plus Pricing */}
      <section
        id="pricing"
        className="border-t border-[#ECEDF0] bg-[#F8F9FA] py-20 dark:border-[#2C2C2E] dark:bg-[#121212]"
      >
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-[#00D09C]">
              Simple Pricing
            </p>
            <h2 className="mt-2 font-display text-3xl font-extrabold text-[#44475B] dark:text-[#F1F2F6]">
              Start free. Upgrade only if you want AA sync.
            </h2>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-[#ECEDF0] bg-white p-7 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#44475B] dark:text-[#F1F2F6]">
                  Free
                </h3>
                <span className="rounded-full bg-[#00D09C]/15 px-2.5 py-0.5 text-xs font-bold text-[#00B386]">
                  Forever ₹0
                </span>
              </div>
              <p className="mt-3 font-display text-4xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                ₹0 <span className="text-sm font-medium text-[#7C7E8C]">/ yr</span>
              </p>
              <ul className="mt-6 space-y-3 text-sm text-[#7C7E8C] dark:text-slate-300">
                {[
                  "In-memory CSV & PDF statement uploads",
                  "DuckDB Daily Safe-to-Spend & What-If Buy box",
                  "AutoPay LAG() price-creep & trial leak alerts",
                  "Browser Web Speech API Hinglish cash logger",
                  "NPCI Circular 241 Nodal & RBI Ombudsman drafts",
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#00D09C]" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/signup"
                className="mt-7 block w-full rounded-lg bg-[#00D09C] px-4 py-3 text-center text-sm font-bold text-white transition hover:bg-[#00B386]"
              >
                Get Started Free
              </Link>
            </div>

            <div className="rounded-2xl border-2 border-[#00D09C] bg-white p-7 dark:bg-[#1B1B1B]">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#44475B] dark:text-[#F1F2F6]">
                  Plus
                </h3>
                <span className="rounded-full bg-[#F8F9FA] px-2.5 py-0.5 text-xs font-semibold text-[#7C7E8C] dark:bg-[#2C2C2E] dark:text-slate-300">
                  Web UPI • Waitlist
                </span>
              </div>
              <p className="mt-3 font-display text-4xl font-extrabold text-[#44475B] tabular-nums dark:text-[#F1F2F6]">
                ₹799 <span className="text-sm font-medium text-[#7C7E8C]">/ yr</span>
              </p>
              <ul className="mt-6 space-y-3 text-sm text-[#7C7E8C] dark:text-slate-300">
                {[
                  "Everything in PaisaPulse Free",
                  "Sahamati Account Aggregator auto-sync",
                  "Multi-bank household & partner split views",
                  "Sarvam Saaras v4 regional voice accuracy",
                  "Automated RB-IOS escalation tracking",
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#00D09C]" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/login"
                className="mt-7 block w-full rounded-lg border border-[#ECEDF0] bg-white px-4 py-3 text-center text-sm font-bold text-[#44475B] transition hover:border-[#00D09C] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
              >
                Join Waitlist
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="border-t border-[#ECEDF0] bg-white py-8 dark:border-[#2C2C2E] dark:bg-[#1B1B1B]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-[#7C7E8C] sm:flex-row sm:px-6 dark:text-slate-400">
          <div className="flex items-center gap-2 font-semibold text-[#44475B] dark:text-[#F1F2F6]">
            <ShieldCheck className="h-4 w-4 text-[#00D09C]" />
            <span>PaisaPulse — Privacy-First Indian Cashflow Copilot</span>
          </div>
          <p>Zero SMS permissions • 0% LLM arithmetic • Strictly non-advisory (SEBI RIA boundary)</p>
        </div>
      </footer>
    </div>
  );
}
