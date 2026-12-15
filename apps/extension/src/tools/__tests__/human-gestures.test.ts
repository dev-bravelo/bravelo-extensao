// Navegador Real: every tool that presses a button or a key gets the human gestures. Upload, download, drag and
// press once ran with the upstream 2 ms press because the dispatcher did not hand them over.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionManager } from "@/session-manager/manager";
import { createStubCdpRunner } from "../shared";

const seen = vi.hoisted(() => new Map<string, unknown>());
const record = vi.hoisted(
  () =>
    (name: string) =>
    async (_manager: unknown, _params: unknown, deps: { human?: unknown }) => {
      seen.set(name, deps.human);
      return {};
    },
);
vi.mock("../upload", () => ({ handleUpload: record("tool.upload") }));
vi.mock("../drag", () => ({ handleDrag: record("tool.drag") }));
vi.mock("../wheel", () => ({ handleWheel: record("tool.wheel") }));
vi.mock("../download", async (original) => ({
  ...(await original<typeof import("../download")>()),
  handleDownload: record("tool.download"),
}));
vi.mock("../interaction", async (original) => ({
  ...(await original<typeof import("../interaction")>()),
  handleClick: record("tool.click"),
  handleHover: record("tool.hover"),
  handleFill: record("tool.fill"),
  handlePress: record("tool.press"),
}));

const REQUESTS = {
  "tool.click": { ref: "e1" },
  "tool.hover": { ref: "e1" },
  "tool.fill": { ref: "e1", value: "a" },
  "tool.press": { key: "Enter" },
  "tool.wheel": { delta_y: 100 },
  "tool.drag": { source: { ref: "e1" }, delta: { x: 10, y: 0 } },
  "tool.upload": { ref: "e1", files: [{ transfer_id: "t", staged_path: "/tmp/a", name: "a" }] },
  "tool.download": { ref: "e1", browser_relative_dir: "bsk-dl" },
};

function fakeAgentWindow(ids: number[]) {
  let i = 0;
  return {
    create: vi.fn(async () => {
      const id = ids[i++];
      if (id === undefined) throw new Error("ran out of fake ids");
      return { windowId: id, initialTabIds: [] };
    }),
    remove: vi.fn(async () => {}),
    ensureActiveTab: vi.fn(async () => 1),
  };
}

const noop = { addListener() {}, removeListener() {} };
beforeEach(() => {
  seen.clear();
  vi.stubGlobal("chrome", {
    tabs: {
      get: async (id: number) => ({ id, windowId: 100, active: true, url: "https://a.test/" }),
      query: async () => [{ id: 1, windowId: 100, active: true, url: "https://a.test/" }],
      sendMessage: async () => ({}),
      onRemoved: noop,
      onDetached: noop,
      onActivated: noop,
    },
    windows: { getAll: async () => [], onFocusChanged: noop, onBoundsChanged: noop },
    runtime: { getURL: (path: string) => path },
  });
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  true,
  false,
])("hands the human gestures to every input tool (humanInput=%s)", async (on) => {
  const { ToolDispatcher } = await import("../dispatcher");
  let deliver: ((frame: unknown) => void) | undefined;
  const sent: unknown[] = [];
  const sessions = new SessionManager({ agentWindow: fakeAgentWindow([100]) });
  await sessions.start("aa11");
  const dispatcher = new ToolDispatcher({
    transport: {
      onMessage: (fn: (frame: unknown) => void) => {
        deliver = fn;
        return { dispose() {} };
      },
      onConnectionStateChange: () => ({ dispose() {} }),
      send: (frame: unknown) => void sent.push(frame),
    } as never,
    sessions,
    cdp: createStubCdpRunner({ send: async () => ({}) }) as never,
    interactionPreferences: {
      ready: async () => {},
      get: () => ({ humanInput: on, antiBotBreaker: false, isolatedPageScripts: true }),
      subscribe: () => () => {},
    } as never,
  });
  dispatcher.start();
  for (const [method, params] of Object.entries(REQUESTS)) {
    deliver!({
      id: method,
      method,
      operation_id: method,
      params: { session_id: "aa11", ...params },
    });
    await vi.waitFor(() =>
      expect(seen.has(method), `${method}: ${JSON.stringify(sent)}`).toBe(true),
    );
    expect(Boolean(seen.get(method)), method).toBe(on);
  }
});
