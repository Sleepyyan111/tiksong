import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DownloadsProvider } from "@/lib/downloads";
import { SettingsProvider } from "@/lib/settings";
import { NativeLibrary } from "./NativeLibrary";
import { NativeSession } from "./native-session";

// UIKit owns the visible interface. This entry point runs the account and library providers.
createRoot(document.getElementById("app")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <SettingsProvider>
      <NativeSession>
        {(owner) => (
          <DownloadsProvider key={owner}>
            <NativeLibrary owner={owner} />
          </DownloadsProvider>
        )}
      </NativeSession>
    </SettingsProvider>
  </QueryClientProvider>,
);
