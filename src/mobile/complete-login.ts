import { supabase } from "../integrations/supabase/client";

// This entry runs in a local, app-created document on the library origin.
async function complete() {
  const element = document.getElementById("session")!;
  try {
    const encoded = element.textContent;
    element.remove();
    if (!encoded) {
      const downloads = "app.tiksong.player://downloads";
      if (!navigator.onLine) { location.replace(downloads); return; }
      const timeout = window.setTimeout(() => location.replace(downloads), 7000);
      try {
        const { data } = await supabase.auth.getSession();
        location.replace(data.session ? "https://tiksong.lovable.app/playlists" : "https://tiksong.lovable.app/auth");
      } finally { clearTimeout(timeout); }
      return;
    }
    const session = JSON.parse(atob(encoded));
    const { error } = await supabase.auth.setSession(session);
    if (error) throw error;
    location.replace("https://tiksong.lovable.app/playlists");
  } catch {
    element.remove();
    document.querySelector("p")!.textContent = "Sign-in didn’t finish. Please try again.";
    document.querySelector("a")!.hidden = false;
  }
}
void complete();
