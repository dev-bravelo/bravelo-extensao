import { describe, expect, it, vi } from "vitest";
import { applyWhenIdle, requestedProfileName } from "../profile-name";

const BASE = "chrome-extension://abc/";
const ask = (name: string) => `${BASE}profile-name?name=${encodeURIComponent(name)}`;

describe("profile name asked by the agent", () => {
  it("reads the name only from the extension's own address", () => {
    expect(requestedProfileName(ask("  Loja São José "), BASE)).toEqual({ name: "Loja São José" });
    for (const url of [
      "https://example.com/profile-name?name=x",
      "chrome-extension://other/profile-name?name=x",
      `${BASE}popup.html?name=x`,
      "not a url",
      undefined,
    ])
      expect(requestedProfileName(url, BASE)).toBeUndefined();
  });

  it("refuses what the popup refuses", () => {
    for (const name of ["", "   ", "a".repeat(49), "4af57579", "two\nlines"])
      expect(requestedProfileName(ask(name), BASE)).toEqual({ error: expect.any(String) });
  });

  it("applies once, only when nothing is running", async () => {
    vi.useFakeTimers();
    let busy = true;
    const apply = vi.fn(async () => {});
    const run = vi.fn(async (operation: () => Promise<void>) => {
      if (busy) return false;
      await operation();
      return true;
    });
    applyWhenIdle(run, apply);
    applyWhenIdle(run, apply);
    await vi.advanceTimersByTimeAsync(3000);
    expect(apply).not.toHaveBeenCalled();
    busy = false;
    await vi.advanceTimersByTimeAsync(3000);
    expect(apply).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
