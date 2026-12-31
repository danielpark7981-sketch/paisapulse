"use client";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "guest" | "user";
  initials: string;
}

const SESSION_KEY = "paisapulse_session_v1";
const GUEST_ID_KEY = "paisapulse_guest_session_id_v1";

export const DEFAULT_GUEST_USER: SessionUser = {
  id: "guest_sandbox",
  name: "Guest Sandbox",
  email: "recruiter-sandbox@paisapulse.in",
  role: "guest",
  initials: "GS",
};

export function getOrCreateGuestSessionId(): string {
  if (typeof window === "undefined") return "sandbox_ssr";
  let gid = window.sessionStorage.getItem(GUEST_ID_KEY);
  if (!gid) {
    gid = `s_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    window.sessionStorage.setItem(GUEST_ID_KEY, gid);
  }
  return gid;
}

export function getSessionUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

export function saveSessionUser(user: SessionUser): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(user));
}

export function signInGuest(): SessionUser {
  const gid = getOrCreateGuestSessionId();
  const guest: SessionUser = {
    ...DEFAULT_GUEST_USER,
    id: `guest_${gid}`,
  };
  saveSessionUser(guest);
  return guest;
}

export function buildUserFromEmail(id: string, email: string, displayName?: string): SessionUser {
  const cleanEmail = email.trim() || "user@paisapulse.in";
  const baseName =
    displayName?.trim() ||
    cleanEmail
      .split("@")[0]
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  const parts = baseName.split(" ").filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : baseName.slice(0, 2).toUpperCase();
  const user: SessionUser = {
    id,
    name: baseName,
    email: cleanEmail,
    role: "user",
    initials: initials || "PP",
  };
  saveSessionUser(user);
  return user;
}

export function signOutSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SESSION_KEY);
}
