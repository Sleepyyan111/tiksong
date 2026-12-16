import { useEffect, useRef, useState } from "react";
import { supabase } from "../integrations/supabase/client";
import type { PublicProfile } from "../lib/library";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const cacheKey = (owner: string) => "tiksong-following:" + owner;

function cached(owner: string): PublicProfile[] {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey(owner)) || "[]");
    return Array.isArray(data) ? data.filter((p) => p && uuid.test(p.id) && p.id !== owner) : [];
  } catch {
    return [];
  }
}

// One object per subscription keeps concurrent follows on different devices independent.
// The existing storage policy confines writes to the signed-in account's folder.
async function following(owner: string) {
  const ids: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from("audio").list(owner + "/following", {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    for (const entry of data)
      if (uuid.test(entry.name) && entry.name !== owner) ids.push(entry.name);
    if (data.length < 100) break;
  }
  const people: PublicProfile[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.rpc("get_profiles", { _ids: ids.slice(i, i + 100) });
    if (error) throw error;
    people.push(...(data ?? []));
  }
  return people;
}

export function usePeople(
  owner: string,
  online: boolean,
  active: boolean,
  query: string,
  discover: boolean,
) {
  const [saved, setSaved] = useState(() => cached(owner));
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [result, setResult] = useState<{
    query: string;
    people: PublicProfile[];
    failed?: boolean;
  }>();
  const [revision, retry] = useState(0);
  const [changing, setChanging] = useState(false);
  const writing = useRef(false);
  const generation = useRef(0);
  const remember = (people: PublicProfile[]) => {
    setSaved(people);
    try {
      localStorage.setItem(cacheKey(owner), JSON.stringify(people));
    } catch {}
  };
  useEffect(() => {
    if (!active || !online || !owner) return;
    let live = true;
    const seq = generation.current;
    setStatus("loading");
    following(owner)
      .then((people) => {
        if (live && seq === generation.current) {
          remember(people);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (live && seq === generation.current) setStatus("failed");
      });
    return () => {
      live = false;
    };
  }, [owner, active, online, revision]);

  const term = query.trim().replace(/^@/, "");
  useEffect(() => {
    if (!active || !discover || !online || !owner || !term) {
      setResult(undefined);
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc("search_profiles", { _q: term });
        if (error) throw error;
        if (live) setResult({ query: term, people: (data ?? []).filter((p) => p.id !== owner) });
      } catch {
        if (live) setResult({ query: term, people: [], failed: true });
      }
    }, 240);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [owner, active, discover, online, term, revision]);

  async function setFollow(person: PublicProfile, add: boolean) {
    if (
      !owner ||
      !online ||
      !uuid.test(person.id) ||
      person.id === owner ||
      writing.current ||
      status !== "ready"
    )
      return;
    writing.current = true;
    setChanging(true);
    generation.current++;
    try {
      const storage = supabase.storage.from("audio");
      const key = owner + "/following/" + person.id;
      const { error } = add
        ? await storage.upload(key, new Blob(["{}"], { type: "application/json" }), {
            upsert: false,
          })
        : await storage.remove([key]);
      if (
        error &&
        !(
          add &&
          (String(error.statusCode) === "409" || error.message === "The resource already exists")
        )
      )
        throw error;
      const next = saved.filter((p) => p.id !== person.id);
      if (add) next.push(person);
      remember(next);
    } finally {
      writing.current = false;
      setChanging(false);
      retry((n) => n + 1);
    }
  }
  return {
    saved,
    status,
    result: online && result?.query === term ? result : undefined,
    changing,
    setFollow,
    retry: () => retry((n) => n + 1),
  };
}
