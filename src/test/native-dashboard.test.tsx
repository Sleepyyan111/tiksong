import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useDashboard } from "../mobile/native-dashboard";

const api = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), sign: vi.fn(), send: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    rpc: api.rpc,
    from: api.from,
    storage: { from: () => ({ createSignedUrl: api.sign }) },
  },
}));
vi.mock("../mobile/native-bridge", () => ({ send: api.send }));

const root = { id: "root", role: "owner", display_name: "Owner", username: "root", track_count: 0 };
const member = {
  id: "member",
  role: "admin",
  display_name: "Listener",
  username: "listener",
  email: "listener@example.test",
  track_count: 1,
  created_at: "2026-01-02",
  avatar_url: null,
};
let actor: string;
beforeEach(() => {
  vi.resetAllMocks();
  actor = "owner";
  api.rpc.mockImplementation((name: string, args) => ({
    abortSignal: async () => ({
      data:
        name === "my_status"
          ? { role: actor }
          : [root, member].filter((u) => u.username.includes(args._q)),
    }),
  }));
  const tracks = {
    select: () => tracks,
    eq: () => tracks,
    order: () => tracks,
    range: () => tracks,
    abortSignal: async () => ({
      data: [{ id: "sound", title: "Test song", artist: "Artist", audio_path: "member/sound" }],
    }),
  };
  api.from.mockReturnValue(tracks);
});
const open = () =>
  renderHook(({ online }) => useDashboard("root", "dashboard", online, false, 1), {
    initialProps: { online: true },
  });

it("keeps the directory above one inline account card and switches or collapses it on tap", async () => {
  const { result } = open();
  await waitFor(() =>
    expect(result.current.rows.map((r) => r.kind)).toEqual(["staffUser", "staffUser"]),
  );
  act(() => result.current.toggle(member.id));
  await waitFor(() => expect(result.current.rows.at(-1)?.action).toBe("staffPreview:sound"));
  const rows = result.current.rows;
  expect(rows[1]).toMatchObject({
    selected: true,
    role: "admin",
    sub: "@listener · listener@example.test · 1 song",
  });
  expect(rows[2]).toMatchObject({ kind: "staffDetail", title: "Listener" });
  expect(rows.find((r) => r.kind === "staffSongs")?.title).toBe("Songs (1)");
  expect(rows.flatMap((r) => r.controls ?? []).map((c) => [c.title, c.disabled])).toEqual([
    ["Rename", false],
    ["Remove picture", true],
    ["Demote", false],
    ["Ban", false],
  ]);
  act(() => result.current.toggle(root.id));
  expect(result.current.rows.some((r) => r.controls)).toBe(false);
  expect(result.current.rows.filter((r) => r.selected)).toHaveLength(1);
  expect(result.current.user?.id).toBe(root.id);
  act(() => result.current.toggle(root.id));
  expect(result.current.rows).toHaveLength(2);
});

it("drops a pending preview on collapse and clears selected account data on search or disconnect", async () => {
  const { result, rerender } = open();
  await waitFor(() => expect(result.current.rows[0]?.kind).toBe("staffUser"));
  act(() => result.current.toggle(member.id));
  await waitFor(() => expect(result.current.rows.at(-1)?.kind).toBe("staffSong"));
  let finish!: (value: object) => void;
  api.sign.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const pause = vi.fn();
  const preview = result.current.perform("staffPreview", "sound", "", pause);
  act(() => result.current.toggle(member.id));
  finish({ data: { signedUrl: "https://example.test/preview" } });
  await preview;
  expect(pause).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
  act(() => result.current.toggle(member.id));
  act(() => result.current.search("root"));
  await waitFor(() => expect(result.current.rows[0]?.title).toBe("Owner"));
  expect(result.current.user).toBeUndefined();
  act(() => result.current.toggle(root.id));
  rerender({ online: false });
  expect(result.current.rows.map((r) => r.title)).toEqual(["Currently offline"]);
  expect(result.current.user).toBeUndefined();
});

it("only exposes permitted moderation controls and owner-only email for the current role", async () => {
  actor = "admin";
  const { result } = open();
  await waitFor(() => expect(result.current.rows[0]?.kind).toBe("staffUser"));
  expect(result.current.rows[1]?.sub).toBe("@listener · 1 song");
  act(() => result.current.toggle(member.id));
  await waitFor(() => expect(result.current.rows.at(-1)?.kind).toBe("staffSong"));
  expect(result.current.rows.flatMap((r) => r.controls ?? []).map((c) => c.title)).toEqual([
    "Rename",
    "Remove picture",
  ]);
  await result.current.perform("moderate-ban", member.id, "", vi.fn());
  await result.current.perform("moderate-picture", member.id, "", vi.fn());
  expect(api.rpc.mock.calls.map(([name]) => name)).toEqual(["my_status", "staff_list_users"]);
});
