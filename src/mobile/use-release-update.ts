import { useCallback, useEffect, useRef, useState } from "react";
import {
  availableVersion,
  installedVersion,
  latestReleaseAPI,
  newerVersion,
  type Platform,
} from "./releases";

const platform: Platform = /Android/i.test(navigator.userAgent) ? "android" : "ios";
const cacheKey = "tiksong-release:" + platform + ":" + installedVersion;
const sixHours = 6 * 60 * 60 * 1000;

function cached() {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey) || "null");
    const time = Number(data?.time);
    return {
      time: time > 0 && time <= Date.now() ? time : 0,
      version:
        typeof data?.version === "string" && newerVersion(data.version)
          ? (data.version as string)
          : null,
    };
  } catch {
    return { time: 0, version: null };
  }
}

export function useReleaseUpdate() {
  const [last, setLast] = useState(cached);
  const [status, setStatus] = useState<"idle" | "checking" | "current" | "error">("idle");
  const pending = useRef<AbortController | null>(null);
  const nextTry = useRef(last.time + sixHours);
  const check = useCallback(async (manual = false) => {
    if (!navigator.onLine) return;
    if (pending.current || (!manual && Date.now() < nextTry.current)) return;
    const controller = new AbortController();
    pending.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12000);
    setStatus("checking");
    try {
      const response = await fetch(latestReleaseAPI, {
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
      });
      if (!response.ok && response.status !== 404) throw new Error("Release check failed");
      const version =
        response.status === 404 ? null : availableVersion(await response.json(), platform);
      if (pending.current !== controller) return;
      const result = { time: Date.now(), version };
      nextTry.current = result.time + sixHours;
      setLast(result);
      setStatus("current");
      try {
        localStorage.setItem(cacheKey, JSON.stringify(result));
      } catch {}
    } catch {
      if (pending.current !== controller) return;
      nextTry.current = Date.now() + 60_000;
      setStatus("error");
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) pending.current = null;
    }
  }, []);
  useEffect(() => {
    const foreground = () => {
      if (!document.hidden) void check();
    };
    const reconnect = () => {
      if (nextTry.current - Date.now() <= 60_000) nextTry.current = 0;
      foreground();
    };
    foreground();
    const tick = window.setInterval(foreground, sixHours);
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", foreground);
      pending.current?.abort();
      pending.current = null;
    };
  }, [check]);
  return { platform, version: last.version, status, check };
}
