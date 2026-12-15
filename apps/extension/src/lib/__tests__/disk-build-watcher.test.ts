import { describe, expect, it, vi } from "vitest";
import { checkDiskBuild } from "../disk-build-watcher";

describe("checkDiskBuild", () => {
  it("reloads only when a different, complete build is on disk and nothing is running", async () => {
    const reload = vi.fn();
    const base = { currentBuild: "a", reload };
    expect(await checkDiskBuild({ ...base, readDiskBuild: async () => "a" })).toBe(false);
    expect(await checkDiskBuild({ ...base, readDiskBuild: async () => undefined })).toBe(false);
    expect(
      await checkDiskBuild({
        ...base,
        readDiskBuild: async () => {
          throw new Error("half written");
        },
      }),
    ).toBe(false);
    expect(
      await checkDiskBuild({ ...base, readDiskBuild: async () => "b", isBusy: () => true }),
    ).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(
      await checkDiskBuild({ ...base, readDiskBuild: async () => "b", isBusy: () => false }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
