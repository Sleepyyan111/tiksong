import { Monitor, Smartphone } from "lucide-react";

const releases = "https://github.com/Sleepyyan111/tiksong/releases";

export function NativeDownloads() {
  return (
    <nav aria-label="Download Nova" className="nova-downloads">
      <a href={releases + "/latest"}><Smartphone aria-hidden="true" />Nova for iPhone</a>
      <a href={releases + "/tag/desktop-stable"}><Monitor aria-hidden="true" />Nova for Windows</a>
    </nav>
  );
}
