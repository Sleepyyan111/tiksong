import { afterEach, expect, it, vi } from "vitest";
import landing from "../../mobile/auth-return.html?raw";

function openCallback(fragment: string) {
  const post = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", post);
  history.replaceState(null, "", "/iframe-oauth/callback?attempt=example" + fragment);
  document.body.innerHTML = landing;
  window.eval(document.querySelector("script")!.textContent!);
  return post;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

it.each([
  "#state=wrong&access_token=sample&refresh_token=sample",
  "#error=access_denied",
  "#state=example&access_token=sample",
])("leaves an incomplete or mismatched login unclaimed", (fragment) => {
  const post = openCallback(fragment);
  expect(post).not.toHaveBeenCalled();
  expect(document.querySelector("p")?.textContent).toContain("try again");
  expect(location.pathname + location.search + location.hash).toBe("/finished");
});

it("returns the session only to the same loopback origin and removes it from history", async () => {
  const post = openCallback("#state=example&access_token=access&refresh_token=refresh");
  await vi.waitFor(() => expect(document.querySelector("p")?.textContent).toContain("Sign-in received"));
  expect(post).toHaveBeenCalledWith("/complete?attempt=example", expect.objectContaining({
    method: "POST", body: JSON.stringify({ access_token: "access", refresh_token: "refresh" }),
  }));
  expect(location.pathname + location.search + location.hash).toBe("/finished");
});
