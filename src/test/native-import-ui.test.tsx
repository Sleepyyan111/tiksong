import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NativeLibrary } from "../mobile/NativeLibrary";
import { coverPixels, host } from "../mobile/native-bridge";

const api = vi.hoisted(() => ({ catalog: vi.fn(), preview: vi.fn() }));
vi.mock("../mobile/native-catalog", async (original) => ({
  ...(await original<typeof import("../mobile/native-catalog")>()),
  fetchCatalog: api.catalog,
}));
vi.mock("../mobile/native-import", () => ({ previewLink: api.preview }));
vi.mock("../mobile/iphone-player", () => ({
  IPhonePlayerProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../lib/player", () => ({ usePlayer: () => ({ queue: [], time: 0 }) }));
vi.mock("../lib/downloads", () => ({ useDownloads: () => ({ offline: [], jobs: {} }) }));
vi.mock("../mobile/use-release-update", () => ({ useReleaseUpdate: () => ({}) }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    rpc: async (method: string) => ({
      data:
        method === "search_profiles"
          ? [{ id: "listener", username: "test", display_name: "Test listener" }]
          : { role: "user" },
    }),
    auth: { getSession: async () => ({ data: {} }) },
    storage: { from: () => ({ list: async () => ({ data: [] }) }) },
  },
}));

type Screen = {
  page: string;
  searchScope: string;
  canRefresh: boolean;
  online: boolean;
  previewing: boolean;
  search: boolean;
  query: string;
  rows: { title: string; kind: string; action: string; disabled?: boolean }[];
};
let screen: Screen;
const command = (name: string, value?: string) => act(() => host.tsNative!.act(name, value));
async function open(names: string[] = []) {
  api.catalog.mockResolvedValue({
    lists: [
      ...names.map((name, i) => ({ id: String(i), name, own: true, track_ids: i ? [] : ["a"] })),
      { id: "public", name: "Café Friends", own: false, track_ids: [] },
    ],
    tracks: [{ id: "a", audio_path: "me/a", title: "Test", source_url: "song" }],
    saved: ["a"],
  });
  host.tsNativeSend = (json) => {
    const data = JSON.parse(json);
    if (data.screen) screen = data.screen;
  };
  render(<NativeLibrary owner="me" />);
  await waitFor(() => expect(screen.online).toBe(true));
}
afterEach(() => {
  cleanup();
  delete host.tsNative;
  delete host.tsNativeSend;
  delete window.tikSongFinishShare;
  localStorage.clear();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it("ignores empty or repeated previews and drops a late response after editing", async () => {
  await open();
  command("tab:import");
  command("preview", "   ");
  expect(api.preview).not.toHaveBeenCalled();
  let finish!: (data: object) => void;
  api.preview.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  command("preview", "  first  ");
  command("preview", "first");
  expect(api.preview).toHaveBeenCalledExactlyOnceWith("first");
  expect(screen.previewing).toBe(true);
  command("clearPreview");
  expect(screen.previewing).toBe(false);
  api.preview.mockResolvedValueOnce({ title: "Second" });
  command("preview", "second");
  await waitFor(() => expect(screen.previewing).toBe(false));
  await act(async () => finish({ title: "First" }));
  expect(screen.rows.find((row) => row.kind === "preview")?.title).toBe("Second");
});

it("stops previewing on disconnect and ignores the stale result", async () => {
  await open();
  command("tab:import");
  let finish!: (data: object) => void;
  api.preview.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  command("preview", "pending");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
  expect(screen.previewing).toBe(false);
  await act(async () => finish({ title: "Late response" }));
  expect(screen.rows.map((row) => row.title)).toEqual(["Connect to preview and add a link."]);
  command("preview", "offline");
  expect(api.preview).toHaveBeenCalledOnce();
});

it("filters owned destinations, retains membership, and resets the search on reopening", async () => {
  await open(["Café Lights", "Late", "Chill", "Rock", "Piano"]);
  command("add:a");
  expect(screen.search).toBe(true);
  command("destinationQuery", "cafe");
  const playlists = () => screen.rows.filter((row) => row.kind === "destination");
  expect(playlists()).toMatchObject([{ title: "Café Lights", disabled: true }]);
  command("destinationQuery", "New mix");
  expect(playlists()).toHaveLength(0);
  expect(screen.rows[0]).toMatchObject({ title: "New playlist", sub: "New mix", disabled: false });
  command("back");
  command("add:a");
  expect(screen.query).toBe("");
  expect(playlists()).toHaveLength(6);
});

it("keeps the picker compact below six owned destinations including Saved", async () => {
  await open(["Night", "Day", "Chill", "Rock"]);
  command("add:a");
  expect(screen.search).toBe(false);
  expect(screen.rows.filter((row) => row.kind === "destination")).toHaveLength(5);
});

it("keeps compact result groups, scopes and the user's place across navigation", async () => {
  await open(["Test 1", "Test 2", "Test 3", "Test 4", "Test 5"]);
  expect(screen.canRefresh).toBe(true);
  command("query", "test");
  expect(screen.searchScope).toBe("All");
  expect(screen.rows.filter((row) => row.kind === "playlist")).toHaveLength(4);
  expect(screen.rows.some((row) => row.action === "scope:Playlists")).toBe(true);
  command("scope:Playlists");
  expect(screen.rows.filter((row) => row.kind === "playlist")).toHaveLength(5);
  expect(screen.rows.some((row) => row.kind === "track")).toBe(false);
  command("list:0");
  expect(screen.query).toBe("");
  command("back");
  expect(screen.query).toBe("test");
  expect(screen.searchScope).toBe("Playlists");
  command("scope:People");
  await waitFor(() =>
    expect(screen.rows.map((row) => row.title)).toEqual(["People", "Test listener"]),
  );
  command("query", "  ");
  expect(screen.searchScope).toBe("");
  await act(async () => host.tsNative!.act("query", "test"));
  expect(screen.searchScope).toBe("All");
});

it("shows cached public matches offline without enabling an import", async () => {
  localStorage.setItem(
    "tiksong-search-sounds:me",
    JSON.stringify([
      { source: "sound", title: "Test recording", artist: "Nova", provider: "TikTok" },
    ]),
  );
  await open();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
  command("query", "test");
  command("scope:Imports");
  expect(screen.canRefresh).toBe(false);
  expect(screen.rows).toMatchObject([
    { title: "Imported sounds" },
    { title: "Test recording", disabled: true },
  ]);
});

it("does not interrupt the picker on foreground, and dismisses a share once", async () => {
  await open();
  const link = "https://vm.tiktok.com/clip";
  window.tikSongFinishShare = vi.fn();
  const receive = () =>
    act(() => {
      window.tikSongReceiveShares?.([link, link]);
    });
  receive();
  expect(screen.page).toBe("import");
  expect(screen.rows.filter((row) => row.kind === "sharedLink")).toHaveLength(1);
  command("shared:" + link);
  expect(screen.page).toBe("pickPlaylist");
  receive();
  expect(screen.page).toBe("pickPlaylist");
  command("back");
  command("tab:library");
  receive();
  expect(screen.page).toBe("library");
  command("tab:import");
  command("discardShare:" + link);
  command("discardShare:" + link);
  expect(window.tikSongFinishShare).toHaveBeenCalledExactlyOnceWith(link);
  expect(screen.rows.some((row) => row.kind === "sharedLink")).toBe(false);
});

it("fits high-density covers without enlarging small source artwork", () => {
  expect(coverPixels(true, 2048)).toBe(960);
  expect(coverPixels(false, 600)).toBe(168);
  expect(coverPixels(true, 240)).toBe(240);
  expect(coverPixels(false, 64)).toBe(64);
});
