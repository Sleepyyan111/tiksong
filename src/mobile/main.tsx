import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DownloadsProvider } from "@/lib/downloads";
import { PlayerProvider } from "@/lib/player";
import { SettingsProvider } from "@/lib/settings";
import { DeviceLibrary } from "./DeviceLibrary";
import "../styles.css";
import "./mobile.css";
import "./interface.css";
import { installSharedImports } from "./shared-import";
import { installBackgroundPlayback } from "./background-playback";

installBackgroundPlayback();
installSharedImports()?.();

createRoot(document.getElementById("app")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <SettingsProvider>
      <DownloadsProvider>
        <PlayerProvider deviceOnly>
          <DeviceLibrary />
        </PlayerProvider>
      </DownloadsProvider>
    </SettingsProvider>
  </QueryClientProvider>,
);
