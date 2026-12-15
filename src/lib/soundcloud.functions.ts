import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { importTrack, previewTrack } from "./soundcloud-import.server";

const input = z.object({
  url: z
    .string()
    .url()
    .max(2000)
    .refine(
      (u) => /^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\//i.test(u),
      "Not a SoundCloud link",
    ),
});

export const previewSoundCloud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(({ data, context }) => previewTrack(context, data.url));

export const importSoundCloud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(({ data, context }) => importTrack(context, data.url));
