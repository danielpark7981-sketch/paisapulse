"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  IndianRupee,
  Lock,
  Mail,
  Moon,
  Sparkles,
  Sun,
} from "lucide-react";
import { buildUserFromEmail, signInGuest } from "@/lib/session";
import { getSupabaseClient, signOutSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";

const TAGLINES = [
  "Zero SMS Permissions",
  "DuckDB Verified Math",
  "Circular 241 Copilot",
];

interface GrowwAuthCardProps {
  initialMode: "signin" | "signup";
}

export default function GrowwAuthCard({ initialMode }: GrowwAuthCardProps) {
  const router = useRouter();
  const { dark, toggleTheme } = useTheme();
  const [authMode, setAuthMode] = useState<"signin" | "signup">(initialMode);
  const [taglineIdx, setTaglineIdx] = useState(0);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setTaglineIdx((i) => (i + 1) % TAGLINES.length);
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  async function handleGuestLogin() {
    await signOutSupabase();
    signInGuest();
    router.push("/dashboard?demo=synthetic");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg(
        "Supabase Auth is not configured in frontend/.env.local. Use Guest Sandbox below."
      );
      return;
    }

    setSubmitting(true);
    try {
      if (authMode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.session && data.user) {
          buildUserFromEmail(data.user.id, data.user.email || email);
          router.push("/dashboard");
        } else {
          setInfoMsg("Account created! Confirm your email from your inbox, then sign in.");
          setAuthMode("signin");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.user) {
          buildUserFromEmail(data.user.id, data.user.email || email);
          router.push("/dashboard");
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F9FA] px-4 py-10 dark:bg-[#121212]">
      {/* Top Bar */}
      <div className="mb-6 flex w-full max-w-4xl items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7C7E8C] transition hover:text-[#44475B] dark:text-slate-400 dark:hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to PaisaPulse
        </Link>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle color theme"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEDF0] bg-white text-[#7C7E8C] dark:border-[#2C2C2E] dark:bg-[#1B1B1B] dark:text-slate-300"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      {/* Groww Iconic Split-Card Auth Container */}
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-[#ECEDF0] bg-white shadow-sm dark:border-[#2C2C2E] dark:bg-[#1B1B1B] md:grid-cols-12">
        {/* Left Panel: Mint-Emerald Geometric Brand Panel */}
        <div
          className="relative flex flex-col justify-between overflow-hidden bg-[#00D09C] p-8 text-white md:col-span-5 md:p-10"
          style={{
            backgroundImage:
              "radial-gradient(circle at 85% 15%, rgba(255,255,255,0.22) 0%, transparent 45%), radial-gradient(circle at 15% 88%, rgba(6,78,59,0.28) 0%, transparent 50%)",
          }}
        >
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#00B386]">
                <IndianRupee className="h-5 w-5 stroke-[2.5]" />
              </div>
              <span className="font-display text-lg font-extrabold tracking-tight">
                PaisaPulse
              </span>
            </div>

            <h1 className="mt-10 font-display text-3xl font-extrabold leading-tight">
              Simple, Privacy-First Cashflow.
            </h1>
            <p className="mt-3 text-xs leading-relaxed text-white/90">
              Row-Level Security per user on Supabase Postgres. Zero SMS permissions.
              Files parsed strictly in memory.
            </p>
          </div>

          {/* Rotating Trust Tagline */}
          <div className="mt-12">
            <div className="h-1 w-8 rounded-full bg-white/80" />
            <p className="mt-3 font-display text-base font-bold tracking-tight">
              {TAGLINES[taglineIdx]}
            </p>
            <div className="mt-3 flex gap-1.5">
              {TAGLINES.map((t, idx) => (
                <span
                  key={t}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === taglineIdx ? "w-5 bg-white" : "w-1.5 bg-white/45"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Right Panel: Pure White Form */}
        <div className="p-8 md:col-span-7 md:p-10">
          {/* Underline Switcher */}
          <div className="flex gap-6 border-b border-[#ECEDF0] dark:border-[#2C2C2E]">
            <button
              type="button"
              onClick={() => {
                setAuthMode("signin");
                setErrorMsg(null);
              }}
              className={`border-b-2 pb-3 text-sm font-bold transition ${
                authMode === "signin"
                  ? "border-[#00D09C] text-[#44475B] dark:text-[#F1F2F6]"
                  : "border-transparent text-[#7C7E8C] hover:text-[#44475B] dark:text-slate-400"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("signup");
                setErrorMsg(null);
              }}
              className={`border-b-2 pb-3 text-sm font-bold transition ${
                authMode === "signup"
                  ? "border-[#00D09C] text-[#44475B] dark:text-[#F1F2F6]"
                  : "border-transparent text-[#7C7E8C] hover:text-[#44475B] dark:text-slate-400"
              }`}
            >
              Sign Up
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-5 flex items-center gap-2 rounded-lg border border-[#EB5B3C]/35 bg-[#EB5B3C]/10 px-3.5 py-2.5 text-xs font-semibold text-[#EB5B3C]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mt-5 flex items-center gap-2 rounded-lg border border-[#00D09C]/35 bg-[#00D09C]/10 px-3.5 py-2.5 text-xs font-semibold text-[#00B386]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-[#7C7E8C] dark:text-slate-400"
              >
                Your Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#7C7E8C]" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[#ECEDF0] bg-white py-2.5 pl-9 pr-3 text-sm text-[#44475B] transition focus:border-[#00D09C] focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-[#7C7E8C] dark:text-slate-400"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#7C7E8C]" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 6 characters"
                  className="w-full rounded-lg border border-[#ECEDF0] bg-white py-2.5 pl-9 pr-3 text-sm text-[#44475B] transition focus:border-[#00D09C] focus:outline-none dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#00D09C] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#00B386] disabled:opacity-60"
            >
              {submitting
                ? "Please wait..."
                : authMode === "signin"
                ? "Continue with Email"
                : "Create Free Account"}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#ECEDF0] dark:bg-[#2C2C2E]" />
            <span className="text-xs font-medium text-[#7C7E8C]">Or</span>
            <div className="h-px flex-1 bg-[#ECEDF0] dark:bg-[#2C2C2E]" />
          </div>

          <button
            type="button"
            data-testid="guest-sandbox-btn"
            onClick={() => void handleGuestLogin()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#ECEDF0] bg-[#F8F9FA] px-4 py-3 text-sm font-semibold text-[#44475B] transition hover:border-[#00D09C] hover:text-[#00B386] dark:border-[#2C2C2E] dark:bg-[#121212] dark:text-[#F1F2F6]"
          >
            <Sparkles className="h-4 w-4 text-[#00D09C]" />
            Continue as Guest / Recruiter Sandbox (1-Click)
          </button>
        </div>
      </div>
    </div>
  );
}
