import { avatarSrc, uploadAvatar, type Profile } from "../lib/library";
import { supabase } from "../integrations/supabase/client";

export type NativeProfile = Profile & { role?: string; avatar?: string | null };
const key = (owner: string) => "tiksong-native-profile:" + owner;

export function cachedProfile(owner: string): NativeProfile {
  try {
    const saved = JSON.parse(localStorage.getItem(key(owner)) || "null");
    if (owner && saved?.id === owner) return saved;
  } catch {
    /* An incomplete snapshot can be fetched again. */
  }
  return { id: owner, display_name: "", username: "", bio: "" };
}

export async function fetchProfile(owner: string, role: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,display_name,username,bio,avatar_url")
    .eq("id", owner)
    .maybeSingle();
  if (error) throw error;
  const profile: NativeProfile = { ...(data ?? cachedProfile(owner)), role };
  try {
    localStorage.setItem(key(owner), JSON.stringify(profile));
  } catch {}
  return { ...profile, avatar: await avatarSrc(profile.avatar_url) };
}

export async function saveProfile(owner: string, input: string) {
  const f = JSON.parse(input) as { username: string; display_name: string; bio: string };
  const username = f.username.trim().toLowerCase();
  if (username && !/^[a-z0-9_.]{3,24}$/.test(username))
    throw new Error("Use 3–24 letters, numbers, underscores or periods for your username.");
  const { error } = await supabase.from("profiles").upsert({
    id: owner,
    username: username || null,
    display_name: f.display_name.trim().slice(0, 50) || null,
    bio: f.bio.trim().slice(0, 160) || null,
  });
  if (error) throw new Error(error.code === "23505" ? "That username is taken." : error.message);
}

export function photoFile(jpeg: string) {
  const binary = atob(jpeg);
  if (!binary.length || binary.length > 5 * 1024 * 1024) throw new Error("Choose a smaller photo.");
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new File([bytes], "photo.jpg", { type: "image/jpeg" });
}

export async function savePhoto(jpeg: string) {
  const { error } = await uploadAvatar(photoFile(jpeg));
  if (error) throw error;
}
