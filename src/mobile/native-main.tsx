import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DownloadsProvider } from "@/lib/downloads";
import { SettingsProvider } from "@/lib/settings";
import { NativeLibrary } from "./NativeLibrary";

// UIKit owns the visible interface. This entry point runs the account and library providers.
createRoot(document.getElementById("app")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <SettingsProvider>
      <DownloadsProvider>
        <NativeLibrary />
      </DownloadsProvider>
    </SettingsProvider>
  </QueryClientProvider>,
);
