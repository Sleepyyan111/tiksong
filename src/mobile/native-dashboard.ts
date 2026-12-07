import { useEffect, useRef, useState } from "react";
import { supabase } from "../integrations/supabase/client";
import type { Database } from "../integrations/supabase/types";
import { send } from "./native-bridge";

type StaffUser = Database["public"]["Functions"]["staff_list_users"]["Returns"][number];
type ImportItem = {
  id: string;
  title: string;
  artist: string | null;
  creator: string | null;
  removed: boolean;
  audio_path: string;
};
type Entry = {
  kind: string;
  title: string;
  action: string;
  sub?: string;
  prompt?: string;
  confirm?: string;
  disabled?: boolean;
};
const hint = (title: string): Entry => ({ kind: "hint", title, action: "" });
const section = (title: string): Entry => ({ kind: "section", title, action: "" });
type Directory = { key: string; users: StaffUser[]; role: string; error?: string };

export function useDashboard(
  owner: string,
  page: string,
  network: boolean,
  blocked: boolean,
  epoch: number,
) {
  const active = !blocked && (page === "dashboard" || page.startsWith("staff:"));
  const target = page.startsWith("staff:") ? page.slice(6) : "";
  const [query, setQuery] = useState(""),
    [version, setVersion] = useState(0);
  const [directory, setDirectory] = useState<Directory>(),
    [imports, setImports] = useState<{ key: string; items: ImportItem[]; error?: string }>();
  const [pending, setPending] = useState(false);
  const writing = useRef(false);
  const key = JSON.stringify([owner, query.trim(), version, epoch]);
  const scope = useRef("");
  scope.current = active && network ? key + target : "";
  const retry = () => setVersion((v) => v + 1);
  // Staff records stay in memory and disappear as soon as the dashboard loses access.
  useEffect(() => {
    if (!active || !network) {
      setDirectory(undefined);
      setImports(undefined);
      return;
    }
    let live = true;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const status = await supabase.rpc("my_status").abortSignal(controller.signal);
          if (status.error) throw status.error;
          const actor = status.data as { role?: string; banned?: boolean } | null;
          if (!actor || actor.banned || !["owner", "admin"].includes(actor.role || "")) {
            if (live) setDirectory({ key, users: [], role: "user" });
            return;
          }
          const { data, error } = await supabase
            .rpc("staff_list_users", { _q: query.trim() })
            .abortSignal(controller.signal);
          if (error) throw error;
          if (live) setDirectory({ key, users: data || [], role: actor.role! });
        } catch (e) {
          if (live)
            setDirectory({
              key,
              role: "",
              users: [],
              error: (e as Error).message || "Couldn’t load the dashboard.",
            });
        }
      },
      query.trim() ? 200 : 0,
    );
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, network, owner, key]);
  const data = active && network && directory?.key === key ? directory : undefined;
  const user = data?.users.find((u) => u.id === target);
  const trackKey = key + target;
  useEffect(() => {
    if (!user || !active || !network) {
      setImports(undefined);
      return;
    }
    let live = true;
    const controller = new AbortController();
    (async () => {
      const items: ImportItem[] = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("tracks")
          .select("id,title,artist,creator,removed,audio_path")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(controller.signal);
        if (error) throw error;
        items.push(...(data || []));
        if (!data || data.length < 200) break;
      }
      if (live) setImports({ key: trackKey, items });
    })().catch((e) => {
      if (live)
        setImports({ key: trackKey, items: [], error: e.message || "Couldn’t load songs." });
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [user, trackKey, active, network]);
  const songs = user && imports?.key === trackKey ? imports : undefined;
  const rows: Entry[] = [];
  const name = (u: StaffUser) => u.display_name || u.username || "Listener";
  const label = (u: StaffUser) =>
    [
      u.username && "@" + u.username,
      data?.role === "owner" && u.email,
      u.role,
      u.banned && "Banned",
    ]
      .filter(Boolean)
      .join(" · ");
  if (!network) rows.push(hint("Currently offline"));
  else if (!data) rows.push(hint("Loading dashboard…"));
  else if (data.error)
    rows.push(
      hint(
        /failed to fetch|load failed|networkerror|network request failed/i.test(data.error)
          ? "Currently offline"
          : data.error,
      ),
      { kind: "action", title: "Retry", action: "staffRetry" },
    );
  else if (data.role === "user") rows.push(hint("You no longer have dashboard access."));
  else if (!target) {
    for (const u of data.users)
      rows.push({
        kind: "action",
        title: name(u),
        sub: label(u) + " · " + u.track_count + " songs",
        action: "staff:" + u.id,
      });
    if (!rows.length) rows.push(hint("No matching accounts."));
  } else if (!user) rows.push(hint("Account no longer in these results."));
  else {
    rows.push(hint(label(user)), hint("Joined " + new Date(user.created_at).toLocaleDateString()));
    if (user.role === "owner") rows.push(hint("The owner account is protected."));
    else {
      rows.push(section("Account controls"));
      const item = (title: string, verb: string, extra: Partial<Entry> = {}) =>
        rows.push({
          kind: "action",
          title,
          action: "moderate-" + verb + ":" + user.id,
          disabled: pending,
          ...extra,
        });
      item("Change username", "rename", { prompt: "New username" });
      if (user.avatar_url)
        item("Remove profile picture", "picture", {
          confirm: "Remove the profile picture for " + name(user) + "?",
        });
      if (data.role === "owner") {
        const admin = user.role === "admin";
        item(admin ? "Remove admin access" : "Make admin", admin ? "demote" : "promote", {
          confirm:
            (admin ? "Remove admin access for " : "Give admin access to ") + name(user) + "?",
        });
        item(user.banned ? "Unban account" : "Ban account", user.banned ? "unban" : "ban", {
          confirm: (user.banned ? "Restore access for " : "Block access for ") + name(user) + "?",
        });
      }
    }
    rows.push(section("Imported songs"));
    if (songs?.error)
      rows.push(hint(songs.error), { kind: "action", title: "Retry", action: "staffRetry" });
    else if (!songs) rows.push(hint("Loading songs…"));
    else if (!songs.items.length) rows.push(hint("No imported songs."));
    else
      for (const t of songs.items)
        rows.push({
          kind: "action",
          title: t.title,
          sub: [t.artist || t.creator, t.removed && "Removed"].filter(Boolean).join(" · "),
          action: "staffPreview:" + t.id,
        });
  }
  async function perform(verb: string, id: string, value: string, pause: () => void) {
    if (
      !user ||
      !data ||
      !active ||
      !network ||
      !navigator.onLine ||
      !["owner", "admin"].includes(data.role)
    )
      return;
    if (verb === "staffPreview") {
      const song = songs?.items.find((s) => s.id === id);
      if (!song) return;
      const { data: link, error } = await supabase.storage
        .from("audio")
        .createSignedUrl(song.audio_path, 120);
      if (error) throw error;
      if (scope.current === trackKey && navigator.onLine) {
        pause();
        send({ system: "staffPreview", owner, target, url: link.signedUrl });
      }
      return;
    }
    if (id !== user.id || user.role === "owner" || writing.current) return;
    const mode = verb.replace(/^moderate-/, "");
    if (!rows.some((r) => r.action === verb + ":" + id)) return;
    writing.current = true;
    setPending(true);
    try {
      let result;
      if (mode === "rename" || mode === "picture") {
        const username = value.trim().toLowerCase();
        if (mode === "rename" && !/^[a-z0-9_.]{3,24}$/.test(username))
          throw new Error("Use 3–24 lowercase letters, numbers, underscores or periods.");
        result = await supabase.rpc("moderate_profile", {
          _target: id,
          _username: mode === "rename" ? username : (null as unknown as string),
          _remove_avatar: mode === "picture",
        });
      } else if (data.role === "owner" && ["demote", "promote"].includes(mode))
        result = await supabase.rpc("set_user_admin", { _target: id, _admin: mode === "promote" });
      else if (data.role === "owner" && ["ban", "unban"].includes(mode))
        result = await supabase.rpc("set_user_ban", { _target: id, _banned: mode === "ban" });
      if (result?.error) throw result.error;
    } finally {
      writing.current = false;
      setPending(false);
      retry();
    }
  }
  return {
    rows,
    query,
    setQuery,
    retry,
    perform,
    user,
    title: user ? name(user) : target ? "Account" : undefined,
  };
}
