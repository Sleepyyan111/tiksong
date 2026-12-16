import { NativeDownloads } from "@/components/native-downloads";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { googleModeHere, signInWithGoogle } from "@/lib/web-google-auth";
import { SignInArt } from "@/components/sign-in-art";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { browserImportHandoff as importHandoff } from "@/lib/import-handoff";

export const Route = createFileRoute("/auth")({
  validateSearch: importHandoff,
  head: () => ({
    meta: [
      { title: "Sign in — Nova" },
      { name: "description", content: "Sign in to your Nova music library." },
      { property: "og:title", content: "Sign in — Nova" },
      { property: "og:description", content: "Sign in to your Nova music library." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const nav = useNavigate();
  const { url } = Route.useSearch();
  const returnUrl = () => url
    ? new URL("/import?" + new URLSearchParams({ url }), window.location.origin).href
    : window.location.origin;
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleOnOriginal, setGoogleOnOriginal] = useState(false);
  useEffect(() => { setGoogleOnOriginal(googleModeHere() === "original-site"); }, []);

  useEffect(() => {
    const openLibrary = () => url ? nav({ to: "/import", search: { url }, replace: true }) : nav({ to: "/" });
    supabase.auth.getSession().then(({ data }) => data.session && openLibrary());
    const { data } = supabase.auth.onAuthStateChange((_e, s) => s && openLibrary());
    return () => data.subscription.unsubscribe();
  }, [nav, url]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res =
      mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: returnUrl() } });
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    if (mode === "up" && !res.data.session) toast.success("Check your email to confirm your account.");
  };

  const google = async () => {
    try { await signInWithGoogle(returnUrl()); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Couldn’t start Google sign-in."); }
  };

  return (
    <div className="nova-signin">
      <SignInArt />
      <main className="nova-signin-content">
      <div className="nova-signin-form">
        <header className="nova-signin-identity">
          <img src="/brand/nova-180.png" width="76" height="76" alt="" />
          <h1 className="type-large">
            <span className="nova-auth-mobile-title">Nova</span>
            <span className="nova-auth-desktop-title">{mode === "in" ? "Welcome back" : "Create account"}</span>
          </h1>
          <p className="type-body mt-2 text-muted-foreground">
            {mode === "in" ? "Sign in to your Nova library." : "Create a Nova account to start your library."}
          </p>
        </header>

        <button
          onClick={google}
          className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-[#747775] bg-[#FFFFFF] text-sm font-semibold text-[#1F1F1F]"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
          {googleOnOriginal ? "Use Google on the original Nova site" : "Continue with Google"}
        </button>

        <div className="my-5 flex items-center gap-3 type-caption">
          <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="nova-email">Email</label>
          <Input id="nova-email" autoComplete="email" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 rounded-xl bg-secondary border-0" />
          <label className="block text-sm font-medium" htmlFor="nova-password">Password</label>
          <Input id="nova-password" autoComplete={mode === "in" ? "current-password" : "new-password"} type="password" required minLength={6} placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 rounded-xl bg-secondary border-0" />
          <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-[0.9375rem] font-semibold">
            {mode === "in" ? "Sign in" : "Create account"}
          </Button>
        </form>
        <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-4 w-full type-meta">
          {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
        </button>
        <NativeDownloads />
      </div>
      </main>
    </div>
  );
}
