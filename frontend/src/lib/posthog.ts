"use client";

import type { ExpAVariant } from "./api";

export const EXP_A_FLAG_KEY = "exp_a_onboarding_reveal";

export function captureClientEvent(
  eventName: string,
  properties?: Record<string, unknown>
) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) {
    // Graceful ₹0 local no-op when PostHog key is unset
    return;
  }
  const host = (
    process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com"
  ).replace(/\/$/, "");
  try {
    void fetch(`${host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: eventName,
        distinct_id: "demo_user_genz",
        properties: {
          [`$feature/${EXP_A_FLAG_KEY}`]: properties?.exp_a_variant || "treatment_reveal",
          ...(properties || {}),
        },
      }),
    });
  } catch {
    // Ignore telemetry network failures
  }
}

export function trackExpAVariantChange(variant: ExpAVariant) {
  captureClientEvent("$feature_flag_called", {
    $feature_flag: EXP_A_FLAG_KEY,
    $feature_flag_response: variant,
    exp_a_variant: variant,
  });
}
