import { describe, expect, it, vi } from "vitest";
import { type CdpRunner, createStubCdpRunner } from "@/tools/shared";
import { waitForScrollSettle } from "../wheel";

function runner(values: string[], contextId: number | undefined) {
  const calls: Array<Record<string, unknown>> = [];
  let i = 0;
  const cdp: CdpRunner = createStubCdpRunner({
    send: (async (_tab: number, _method: string, params?: object) => {
      calls.push(params as Record<string, unknown>);
      return { result: { value: values[Math.min(i++, values.length - 1)] } };
    }) as CdpRunner["send"],
  });
  cdp.isolatedContextId = async () => contextId;
  return { cdp, calls };
}

describe("waitForScrollSettle (Navegador Real)", () => {
  it("returns once the position under the pointer stops changing, reading in the isolated world", async () => {
    const sleep = vi.fn(async () => {});
    const { cdp, calls } = runner(
      ["0,100,10,0", "0,180,10,0", "0,200,10,0", "0,200,10,0", "0,200,10,0"],
      9,
    );
    await waitForScrollSettle(cdp, 1, { x: 5, y: 5 }, undefined, sleep);
    expect(calls).toHaveLength(5);
    expect(calls.every((c) => c.contextId === 9)).toBe(true);
  });

  it("never reads in the page's main world: without an isolated context it just waits", async () => {
    const sleep = vi.fn(async () => {});
    const { cdp, calls } = runner(["x"], undefined);
    await waitForScrollSettle(cdp, 1, { x: 5, y: 5 }, undefined, sleep);
    expect(calls).toHaveLength(0);
    expect(sleep).toHaveBeenCalledWith(400);
  });
});
