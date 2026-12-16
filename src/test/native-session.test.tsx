import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NativeSession } from "../mobile/native-session";
import { host } from "../mobile/native-bridge";

const auth = vi.hoisted(() => ({ onAuthStateChange: vi.fn(), signInWithPassword: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({ supabase: { auth } }));
vi.mock("../mobile/iphone-player", () => ({
  clearIPhoneQueue: vi.fn(),
  usesIPhonePlayer: () => false,
}));
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  delete host.tsNative;
  vi.clearAllMocks();
});

it("mounts private screens only inside a session and removes them on sign-out", async () => {
  let notify: (event: string, session: { user: { id: string } } | null) => void = () => {};
  auth.onAuthStateChange.mockImplementation((fn) => {
    notify = fn;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  render(<NativeSession>{(owner) => <div>Library for {owner}</div>}</NativeSession>);
  act(() => notify("INITIAL_SESSION", null));
  host.tsNative!.act("tab:profile");
  host.tsNative!.act("swipeNext");
  host.tsNative!.act("dashboard");
  expect(screen.queryByText(/Library for/)).toBeNull();
  act(() => notify("SIGNED_IN", { user: { id: "listener" } }));
  expect(screen.getByText("Library for listener")).toBeTruthy();
  act(() => notify("SIGNED_OUT", null));
  await waitFor(() => expect(screen.queryByText(/Library for/)).toBeNull());
});

it("keeps an orphaned user ID locked while offline", () => {
  vi.stubGlobal("navigator", { onLine: false });
  const project = new URL(import.meta.env["VITE_SUPABASE_URL"]).hostname.split(".")[0];
  localStorage.setItem(
    "sb-" + project + "-auth-token",
    JSON.stringify({ user: { id: "old-user" } }),
  );
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  render(<NativeSession>{() => <div>Private songs</div>}</NativeSession>);
  expect(screen.queryByText("Private songs")).toBeNull();
});
