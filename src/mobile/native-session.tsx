import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "../integrations/supabase/client";
import { useSettings } from "../lib/settings";
import { host, send } from "./native-bridge";
import { clearIPhoneQueue, usesIPhonePlayer } from "./iphone-player";

// A previously signed-in listener can open downloads when token refresh needs a network.
function offlineOwner() {
  if (navigator.onLine) return "";
  try {
    const key =
      "sb-" + new URL(import.meta.env["VITE_SUPABASE_URL"]).hostname.split(".")[0] + "-auth-token";
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    return saved?.access_token && saved?.refresh_token && saved.user?.id
      ? String(saved.user.id)
      : "";
  } catch {
    return "";
  }
}

export function NativeSession({ children }: { children: (owner: string) => ReactNode }) {
  const [owner, setOwner] = useState<string | null>(() => offlineOwner() || null);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id || (event === "SIGNED_OUT" ? "" : offlineOwner());
      setOwner(id);
      if (!id && usesIPhonePlayer()) void clearIPhoneQueue().catch(() => {});
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return owner ? children(owner) : <SignIn restoring={owner === null} />;
}

function SignIn({ restoring }: { restoring: boolean }) {
  const { settings } = useSettings();
  const [online, setOnline] = useState(navigator.onLine),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    const network = () => setOnline(navigator.onLine);
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    return () => {
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
    };
  }, []);
  const screen = {
    owner: "",
    page: "signin",
    tab: "",
    depth: 1,
    back: false,
    blocked: false,
    search: false,
    preferences: settings,
    title: "TikSong",
    subtitle: restoring ? "Opening your account…" : "Sign in to your music.",
    rows: [],
    mini: null,
    canSkip: false,
    online: online && !restoring && !busy,
    restoring,
    notice: message || (!online ? "Connect to the internet to sign in." : ""),
    offline: !online,
  };
  const serial = JSON.stringify(screen);
  useEffect(() => {
    send({ screen: JSON.parse(serial) });
  }, [serial]);
  host.tsNative = {
    art: () => {},
    refresh: () => send({ screen }),
    act: async (action, value = "") => {
      if (
        !["login", "email", "signup", "session"].includes(action) ||
        !navigator.onLine ||
        pending.current
      )
        return;
      if (action === "login") {
        send({ system: "login" });
        return;
      }
      if (!value) {
        if (action !== "session") send({ system: "credentials", mode: action });
        return;
      }
      pending.current = true;
      setBusy(true);
      setMessage("");
      try {
        const input = JSON.parse(value);
        const result =
          action === "session"
            ? await supabase.auth.setSession(input)
            : action === "email"
              ? await supabase.auth.signInWithPassword(input)
              : await supabase.auth.signUp({
                  ...input,
                  options: { emailRedirectTo: location.origin },
                });
        if (result.error) throw result.error;
        if (!result.data.session) setMessage("Check your email to finish signing up.");
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "Couldn’t sign in. Try again.");
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
  };
  return null;
}
