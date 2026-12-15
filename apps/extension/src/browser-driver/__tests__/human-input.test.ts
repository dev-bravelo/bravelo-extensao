import { describe, expect, it } from "vitest";
import {
  BACKSPACE,
  createHumanInput,
  entryPoint,
  FAST_TYPING_THRESHOLD,
  humanPath,
  humanTiming,
  keyDescriptor,
  MAX_KEYED_CHARS,
  moveHumanly,
  pressKeyHumanly,
  setKeyboardPlatform,
  typeHumanly,
  WHEEL_NOTCH_PX,
  wheelNotches,
} from "../human-input";

/** Deterministic RNG (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("humanPath", () => {
  it("ends exactly on the target with many intermediate points and real movement", () => {
    const path = humanPath({ x: 100, y: 100 }, { x: 600, y: 420 }, seeded(1));
    expect(path.length).toBeGreaterThanOrEqual(12);
    expect(path.length).toBeLessThanOrEqual(60);
    expect(path.at(-1)).toEqual({ x: 600, y: 420 });
    const moves = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
    expect(moves.every((m) => m > 0)).toBe(true);
  });

  it("is not a straight line (curved) and eases in and out", () => {
    const from = { x: 0, y: 0 };
    const to = { x: 800, y: 0 };
    const path = humanPath(from, to, seeded(7));
    expect(Math.max(...path.map((p) => Math.abs(p.y)))).toBeGreaterThan(5);
    const steps = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
    const middle = steps[Math.floor(steps.length / 2)]!;
    expect(middle).toBeGreaterThan(steps[0]!);
    expect(middle).toBeGreaterThan(steps.at(-1)!);
  });

  it("varies between runs", () => {
    const a = humanPath({ x: 10, y: 10 }, { x: 500, y: 300 }, seeded(1));
    const b = humanPath({ x: 10, y: 10 }, { x: 500, y: 300 }, seeded(2));
    expect(a).not.toEqual(b);
  });

  it("returns only the target for negligible distances", () => {
    expect(humanPath({ x: 5, y: 5 }, { x: 6, y: 5 }, seeded(1))).toEqual([{ x: 6, y: 5 }]);
  });
});

describe("timings and wheel", () => {
  it("keeps press and key durations inside human ranges", () => {
    const rng = seeded(3);
    for (let i = 0; i < 200; i++) {
      const press = humanTiming.pressMs(rng);
      expect(press).toBeGreaterThanOrEqual(60);
      expect(press).toBeLessThanOrEqual(150);
      const hold = humanTiming.keyHoldMs(rng);
      expect(hold).toBeGreaterThanOrEqual(35);
      expect(hold).toBeLessThanOrEqual(95);
    }
  });

  it("splits wheel deltas into 100 px notches preserving the total and sign", () => {
    expect(wheelNotches(400)).toEqual([100, 100, 100, 100]);
    expect(wheelNotches(-250)).toEqual([-100, -100, -50]);
    expect(wheelNotches(0)).toEqual([]);
    expect(wheelNotches(Number.NaN)).toEqual([]);
    expect(WHEEL_NOTCH_PX).toBe(100);
  });

  it("starts unknown pointers away from the target, inside the viewport quadrant", () => {
    const rng = seeded(9);
    for (let i = 0; i < 50; i++) {
      const p = entryPoint({ x: 20, y: 20 }, rng);
      expect(p.x).toBeGreaterThanOrEqual(1);
      expect(p.y).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("typeHumanly and pressKeyHumanly", () => {
  it("types one key at a time with keyDown/keyUp pairs, Shift around capitals and newline delegation", async () => {
    const sent: Record<string, unknown>[] = [];
    const inserted: string[] = [];
    const human = createHumanInput(seeded(11), async () => {});
    await typeHumanly(
      human,
      async (p) => sent.push(p),
      "aB\n1",
      async (t) => inserted.push(t),
    );
    expect(inserted).toEqual(["\n"]);
    expect(sent.map((p) => `${p.type}:${p.key}`)).toEqual([
      "keyDown:a",
      "keyUp:a",
      "rawKeyDown:Shift",
      "keyDown:B",
      "keyUp:B",
      "keyUp:Shift",
      "keyDown:1",
      "keyUp:1",
    ]);
    expect(sent[0]).toMatchObject({ code: "KeyA", windowsVirtualKeyCode: 65, text: "a" });
    expect(sent[3]).toMatchObject({ code: "KeyB", modifiers: 8, text: "B", unmodifiedText: "b" });
    expect(sent.some((p) => "text" in p && p.type === "keyUp")).toBe(false);
  });

  it("sends the Windows native key code only on Windows (Navegador Real, macOS support)", async () => {
    const typeAll = async () => {
      const sent: Record<string, unknown>[] = [];
      const human = createHumanInput(seeded(3), async () => {});
      await typeHumanly(
        human,
        async (p) => sent.push(p),
        "Aé",
        async () => {},
      );
      await pressKeyHumanly(human, async (p) => sent.push(p), BACKSPACE);
      return sent;
    };
    try {
      setKeyboardPlatform("win");
      const win = await typeAll();
      expect(win.every((p) => typeof p.nativeVirtualKeyCode === "number")).toBe(true);
      setKeyboardPlatform("mac");
      const mac = await typeAll();
      expect(mac.length).toBe(win.length);
      expect(mac.some((p) => "nativeVirtualKeyCode" in p)).toBe(false);
      expect(mac.map((p) => `${p.type}:${p.code}:${p.windowsVirtualKeyCode}`)).toEqual(
        win.map((p) => `${p.type}:${p.code}:${p.windowsVirtualKeyCode}`),
      );
    } finally {
      setKeyboardPlatform("win");
    }
  });

  it("maps Brazilian ABNT2 keys: ç, punctuation positions and accents through dead keys", () => {
    expect(keyDescriptor("ç")).toMatchObject({
      code: "Semicolon",
      windowsVirtualKeyCode: 186,
      shift: false,
    });
    expect(keyDescriptor("Ç")).toMatchObject({ code: "Semicolon", shift: true });
    expect(keyDescriptor("/")).toMatchObject({ code: "IntlRo", windowsVirtualKeyCode: 193 });
    expect(keyDescriptor("?")).toMatchObject({ code: "IntlRo", shift: true });
    expect(keyDescriptor(";")).toMatchObject({ code: "Slash", windowsVirtualKeyCode: 191 });
    expect(keyDescriptor("@")).toMatchObject({ code: "Digit2", shift: true });
    expect(keyDescriptor("á")).toMatchObject({
      key: "á",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      releaseKey: "a",
      dead: { key: "Dead", code: "BracketLeft", shift: false },
    });
    expect(keyDescriptor("Ã")).toMatchObject({
      code: "KeyA",
      shift: true,
      dead: { code: "Quote", shift: false },
    });
    expect(keyDescriptor("ê")).toMatchObject({ dead: { code: "Quote", shift: true } });
    expect(keyDescriptor("à")).toMatchObject({ dead: { code: "BracketLeft", shift: true } });
    expect(keyDescriptor("ü")).toMatchObject({ dead: { code: "Digit6", shift: true } });
    expect(keyDescriptor("😀")).toMatchObject({ code: "", windowsVirtualKeyCode: 0 });
  });

  it("types an accented letter as dead key then letter, with the base letter on keyUp", async () => {
    const sent: Record<string, unknown>[] = [];
    await typeHumanly(
      createHumanInput(seeded(5), async () => {}),
      async (p) => sent.push(p),
      "ã",
      async () => {},
    );
    expect(sent.map((p) => `${p.type}:${p.key}:${p.code}`)).toEqual([
      "rawKeyDown:Dead:Quote",
      "keyUp:Dead:Quote",
      "keyDown:ã:KeyA",
      "keyUp:a:KeyA",
    ]);
    expect(sent[2]).toMatchObject({ text: "ã" });
    expect(sent.slice(0, 2).every((p) => !("text" in p))).toBe(true);
  });

  it("uses a faster cadence for long texts so fills stay inside the tool timeout", async () => {
    const slow: number[] = [];
    const fast: number[] = [];
    await typeHumanly(
      createHumanInput(seeded(1), async (ms) => void slow.push(ms)),
      async () => {},
      "abcdef",
      async () => {},
    );
    await typeHumanly(
      createHumanInput(seeded(1), async (ms) => void fast.push(ms)),
      async () => {},
      "x".repeat(FAST_TYPING_THRESHOLD + 1),
      async () => {},
    );
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(fast)).toBeLessThan(avg(slow));
    expect(Math.max(...fast)).toBeLessThanOrEqual(70);
  });

  it("types at most MAX_KEYED_CHARS key by key and inserts the rest at once, within the tool budget", async () => {
    const keyDowns: string[] = [];
    const inserted: string[] = [];
    let slept = 0;
    const text = "a".repeat(400);
    await typeHumanly(
      createHumanInput(seeded(3), async (ms) => {
        slept += ms;
      }),
      async (p) => {
        if (p.type === "keyDown") keyDowns.push(String(p.key));
      },
      text,
      async (t) => inserted.push(t),
    );
    expect(keyDowns).toHaveLength(MAX_KEYED_CHARS);
    expect(inserted).toEqual(["a".repeat(400 - MAX_KEYED_CHARS)]);
    // Worst-case cadence for the keyed part: 120 × (70 + 45) ms ≈ 13.8 s, far from the 30 s tool timeout.
    expect(slept).toBeLessThan(15_000);
  });

  it("jumps straight to the target when moves are acknowledged slowly (minimized/throttled window)", async () => {
    let clock = 0;
    const human = createHumanInput(seeded(4), async (ms) => {
      clock += ms;
    });
    human.now = () => clock;
    const sent: Array<{ x: number; y: number }> = [];
    await moveHumanly(human, 1, { x: 400, y: 300 }, async (p) => {
      sent.push({ x: p.x as number, y: p.y as number });
      clock += 1000; // each move acknowledged after ~1 s, like a window that renders no frames
    });
    expect(sent.length).toBe(2);
    expect(sent.at(-1)).toEqual({ x: 400, y: 300 });
    expect(human.pointer.get(1)).toEqual({ x: 400, y: 300 });
  });

  it("keeps the whole curved path when frames render normally", async () => {
    let clock = 0;
    const human = createHumanInput(seeded(4), async (ms) => {
      clock += ms;
    });
    human.now = () => clock;
    const sent: unknown[] = [];
    await moveHumanly(human, 1, { x: 400, y: 300 }, async (p) => {
      sent.push(p);
      clock += 4;
    });
    expect(sent.length).toBeGreaterThan(10);
  });

  it("releases a held key even when aborted during the hold", async () => {
    const sent: Record<string, unknown>[] = [];
    const human = createHumanInput(seeded(2), async () => {
      throw new DOMException("aborted", "AbortError");
    });
    await expect(pressKeyHumanly(human, async (p) => sent.push(p), BACKSPACE)).rejects.toThrow();
    expect(sent.map((p) => p.type)).toEqual(["rawKeyDown", "keyUp"]);
  });
});

describe("moveHumanly", () => {
  it("dispatches the whole path, remembers the pointer and continues from it", async () => {
    const sent: Record<string, unknown>[] = [];
    const slept: number[] = [];
    const human = createHumanInput(seeded(4), async (ms) => {
      slept.push(ms);
    });
    await moveHumanly(human, 7, { x: 300, y: 200 }, async (p) => sent.push(p), { modifiers: 0 });
    expect(sent.length).toBeGreaterThanOrEqual(12);
    expect(sent.every((p) => p.type === "mouseMoved" && p.modifiers === 0)).toBe(true);
    expect(sent.at(-1)).toMatchObject({ x: 300, y: 200 });
    expect(human.pointer.get(7)).toEqual({ x: 300, y: 200 });
    expect(slept.every((ms) => ms >= 8 && ms <= 16)).toBe(true);
    sent.length = 0;
    await moveHumanly(human, 7, { x: 300, y: 201 }, async (p) => sent.push(p));
    expect(sent).toEqual([{ type: "mouseMoved", x: 300, y: 201 }]);
  });

  it("stops dispatching when aborted", async () => {
    const controller = new AbortController();
    const sent: unknown[] = [];
    const human = createHumanInput(seeded(5), async () => {
      if (sent.length === 3) controller.abort();
    });
    await expect(
      moveHumanly(human, 1, { x: 900, y: 700 }, async (p) => sent.push(p), {}, controller.signal),
    ).rejects.toThrow();
    expect(sent.length).toBe(3);
  });
});
