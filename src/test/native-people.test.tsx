import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePeople } from "../mobile/native-people";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const person = { id: other, username: "jay", display_name: "Jay", bio: null, avatar_url: null };
const store = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), remove: vi.fn(), rpc: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: { storage: { from: () => store }, rpc: store.rpc },
}));
afterEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
});

it("syncs a following list across sessions and scopes the offline cache to the account", async () => {
  const edges = new Set<string>();
  store.list.mockImplementation(async () => ({
    data: [...edges].map((name) => ({ name })),
    error: null,
  }));
  store.upload.mockImplementation(async (path: string) => {
    expect(path).toBe(owner + "/following/" + other);
    edges.add(other);
    return { error: null };
  });
  store.remove.mockImplementation(async ([path]) => {
    expect(path).toBe(owner + "/following/" + other);
    edges.delete(other);
    return { error: null };
  });
  store.rpc.mockImplementation(async (op: string, args) => {
    if (op === "search_profiles") {
      expect(args._q).toBe("jay");
      return { data: [person, { ...person, id: owner }], error: null };
    }
    expect(op).toBe("get_profiles");
    expect(args._ids).toEqual([other]);
    return { data: [person], error: null };
  });
  const first = renderHook(() => usePeople(owner, true, true, "@jay", true));
  await waitFor(() => expect(first.result.current.result?.people).toEqual([person]));
  await act(() => first.result.current.setFollow(person, true));
  await waitFor(() => expect(first.result.current.status).toBe("ready"));
  expect(first.result.current.saved).toEqual([person]);
  first.unmount();
  const offline = renderHook(() => usePeople(owner, false, true, "", false));
  expect(offline.result.current.saved).toEqual([person]);
  offline.unmount();
  const separate = renderHook(() => usePeople(other, false, true, "", false));
  expect(separate.result.current.saved).toEqual([]);
  separate.unmount();
  localStorage.clear();
  const second = renderHook(() => usePeople(owner, true, true, "", false));
  await waitFor(() => expect(second.result.current.saved).toEqual([person]));
  await act(() => second.result.current.setFollow(person, false));
  await waitFor(() => expect(second.result.current.status).toBe("ready"));
  expect(second.result.current.saved).toEqual([]);
  expect(edges.size).toBe(0);
});

it("keeps a failed follow out of the list and lets the user retry", async () => {
  store.list.mockResolvedValue({ data: [], error: null });
  store.upload.mockResolvedValue({ error: new Error("Couldn't sync") });
  const hook = renderHook(() => usePeople(owner, true, true, "", false));
  await waitFor(() => expect(hook.result.current.status).toBe("ready"));
  await act(async () => {
    await expect(hook.result.current.setFollow(person, true)).rejects.toThrow("Couldn't sync");
  });
  await waitFor(() => expect(hook.result.current.status).toBe("ready"));
  expect(hook.result.current.saved).toEqual([]);
});
