import { createLovableAuth } from "@lovable.dev/cloud-auth-js";
import { supabase } from "@/integrations/supabase/client";

const originalSite = "https://tiksong.lovable.app";
const lovableHost = /(^|\.)(lovable\.app|lovableproject\.com)$/;
type GoogleMode = "broker" | "supabase" | "original-site";

export function googleMode(hostname: string, setting?: string): GoogleMode {
  if (lovableHost.test(hostname)) return "broker";
  if (setting === "broker" || setting === "supabase") return setting;
  return "original-site";
}

export function googleModeHere() {
  return googleMode(window.location.hostname, import.meta.env['VITE_GOOGLE_AUTH_MODE']);
}

export async function signInWithGoogle(redirectUri: string) {
  const mode = googleModeHere();
  if (mode === "original-site") {
    const link = new URL("/auth", originalSite);
    link.search = new URL(redirectUri).search;
    window.location.assign(link.href);
    return;
  }
  if (mode === "supabase") {
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectUri } });
    if (error) throw error;
    return;
  }
  const oauthBrokerUrl = lovableHost.test(window.location.hostname)
    ? "/~oauth/initiate" : new URL("/~oauth/initiate", originalSite).href;
  const broker = createLovableAuth({ oauthBrokerUrl });
  const result = await broker.signInWithOAuth("google", { redirect_uri: redirectUri });
  if (result.error) throw result.error;
  if (!result.redirected) {
    const { error } = await supabase.auth.setSession(result.tokens);
    if (error) throw error;
  }
}
