/**
 * Navegador Real: human-like native input timing and pointer paths.
 *
 * Anti-bot SDKs record pointer movement, press duration and key cadence. Upstream BrowserSkill teleported the
 * pointer (one `mouseMoved` exactly on the target, zero movement), held the button for ~2 ms and pasted text with
 * `Input.insertText`. This module supplies the missing behavior while every dispatch still goes through the
 * caller's guarded CDP runner (cooperation leases, timestamps and expectations stay intact).
 *
 * Pure helpers (`humanPath`, timings) take an injectable RNG so tests are deterministic.
 */

export interface Point {
  x: number;
  y: number;
}

export type Rng = () => number;
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface HumanInput {
  rng: Rng;
  sleep: Sleep;
  /** Last pointer position dispatched per tab (CSS pixels in the root viewport). */
  pointer: Map<number, Point>;
  /** Monotonic clock in ms (test seam). */
  now: () => number;
}

const between = (rng: Rng, min: number, max: number) => min + rng() * (max - min);

export const humanTiming = {
  /** Hover dwell between the end of the path and the press. */
  preClickMs: (rng: Rng) => between(rng, 70, 190),
  /** Button held down (real clicks: ~60–150 ms). */
  pressMs: (rng: Rng) => between(rng, 60, 150),
  /** Gap between consecutive `mouseMoved` events of one path (~60–120 Hz). */
  stepMs: (rng: Rng) => between(rng, 8, 16),
  /** Key held down. */
  keyHoldMs: (rng: Rng) => between(rng, 35, 95),
  /** Gap between keys. */
  interKeyMs: (rng: Rng) => between(rng, 60, 210),
  /** Gap between wheel notches. */
  wheelGapMs: (rng: Rng) => between(rng, 45, 140),
};

/** Chrome on Windows scrolls 100 CSS px per wheel notch. */
export const WHEEL_NOTCH_PX = 100;

/** Split a wheel delta into fixed-size notches plus a final remainder, preserving the total. */
export function wheelNotches(delta: number): number[] {
  if (!Number.isFinite(delta) || delta === 0) return [];
  const sign = Math.sign(delta);
  const steps: number[] = [];
  let left = Math.abs(delta);
  while (left > 0) {
    const step = Math.min(WHEEL_NOTCH_PX, left);
    steps.push(sign * step);
    left -= step;
  }
  return steps;
}

/**
 * Plausible start point when the pointer position of a tab is unknown: somewhere 120–360 px away from the target,
 * kept inside the positive viewport quadrant.
 */
export function entryPoint(to: Point, rng: Rng): Point {
  const angle = rng() * Math.PI * 2;
  const distance = between(rng, 120, 360);
  return {
    x: Math.max(1, to.x + Math.cos(angle) * distance),
    y: Math.max(1, to.y + Math.sin(angle) * distance),
  };
}

/**
 * A curved, ease-in-out pointer path from `from` to `to` (exclusive of `from`, inclusive of `to`): cubic Bézier
 * with control points bent to one side, small jitter on intermediate points, 12–60 points depending on distance.
 * The last point is exactly `to` so hit-testing stays on the verified target.
 */
export function humanPath(from: Point, to: Point, rng: Rng): Point[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 2) return [{ ...to }];
  const steps = Math.max(12, Math.min(60, Math.round(distance / 9)));
  const nx = -dy / distance;
  const ny = dx / distance;
  const bend = between(rng, -0.22, 0.22) * distance;
  const c1 = { x: from.x + dx * 0.28 + nx * bend, y: from.y + dy * 0.28 + ny * bend };
  const c2 = { x: from.x + dx * 0.72 + nx * bend * 0.45, y: from.y + dy * 0.72 + ny * bend * 0.45 };
  const points: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const linear = i / steps;
    const t = linear < 0.5 ? 2 * linear * linear : 1 - (-2 * linear + 2) ** 2 / 2;
    const u = 1 - t;
    const jitter = i === steps ? 0 : 0.7;
    points.push({
      x:
        u * u * u * from.x +
        3 * u * u * t * c1.x +
        3 * u * t * t * c2.x +
        t * t * t * to.x +
        between(rng, -jitter, jitter),
      y:
        u * u * u * from.y +
        3 * u * u * t * c1.y +
        3 * u * t * t * c2.y +
        t * t * t * to.y +
        between(rng, -jitter, jitter),
    });
  }
  points[points.length - 1] = { ...to };
  return points;
}

export interface KeyStroke {
  key: string;
  code: string;
  windowsVirtualKeyCode: number;
  shift: boolean;
}

export interface KeyDescriptor extends KeyStroke {
  /** Dead key pressed before this character (Brazilian ABNT2 accents: ´ ` ~ ^ ¨). */
  dead?: KeyStroke;
  /** Key reported on keyUp after a dead-key composition (the base letter, as Chrome on Windows does). */
  releaseKey?: string;
}

/** Physical ABNT2 positions of punctuation: [code, Windows virtual key, shifted]. */
const ABNT2_SYMBOLS: Record<string, [string, number, boolean]> = {
  "!": ["Digit1", 49, true],
  "@": ["Digit2", 50, true],
  "#": ["Digit3", 51, true],
  $: ["Digit4", 52, true],
  "%": ["Digit5", 53, true],
  "&": ["Digit7", 55, true],
  "*": ["Digit8", 56, true],
  "(": ["Digit9", 57, true],
  ")": ["Digit0", 48, true],
  "-": ["Minus", 189, false],
  _: ["Minus", 189, true],
  "=": ["Equal", 187, false],
  "+": ["Equal", 187, true],
  ",": ["Comma", 188, false],
  "<": ["Comma", 188, true],
  ".": ["Period", 190, false],
  ">": ["Period", 190, true],
  ";": ["Slash", 191, false],
  ":": ["Slash", 191, true],
  "/": ["IntlRo", 193, false],
  "?": ["IntlRo", 193, true],
  "'": ["Backquote", 192, false],
  '"': ["Backquote", 192, true],
  "[": ["BracketRight", 221, false],
  "{": ["BracketRight", 221, true],
  "]": ["Backslash", 220, false],
  "}": ["Backslash", 220, true],
  "\\": ["IntlBackslash", 226, false],
  "|": ["IntlBackslash", 226, true],
  ç: ["Semicolon", 186, false],
  Ç: ["Semicolon", 186, true],
};

/** ABNT2 dead keys: ´ (unshifted) and ` (shifted) on BracketLeft; ~ (unshifted) and ^ (shifted) on Quote; ¨ = Shift+6. */
const DEAD_KEYS: Record<string, KeyStroke> = {
  acute: { key: "Dead", code: "BracketLeft", windowsVirtualKeyCode: 219, shift: false },
  grave: { key: "Dead", code: "BracketLeft", windowsVirtualKeyCode: 219, shift: true },
  tilde: { key: "Dead", code: "Quote", windowsVirtualKeyCode: 222, shift: false },
  circumflex: { key: "Dead", code: "Quote", windowsVirtualKeyCode: 222, shift: true },
  diaeresis: { key: "Dead", code: "Digit6", windowsVirtualKeyCode: 54, shift: true },
};

/** Combining mark (NFD) → dead key that produces it. */
const COMBINING_TO_DEAD: Record<string, KeyStroke | undefined> = {
  "\u0301": DEAD_KEYS.acute,
  "\u0300": DEAD_KEYS.grave,
  "\u0303": DEAD_KEYS.tilde,
  "\u0302": DEAD_KEYS.circumflex,
  "\u0308": DEAD_KEYS.diaeresis,
};

function letterStroke(ch: string): KeyStroke | undefined {
  if (/^[a-z]$/.test(ch))
    return {
      key: ch,
      code: `Key${ch.toUpperCase()}`,
      windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0),
      shift: false,
    };
  if (/^[A-Z]$/.test(ch))
    return { key: ch, code: `Key${ch}`, windowsVirtualKeyCode: ch.charCodeAt(0), shift: true };
  return undefined;
}

/**
 * CDP key fields for one typed character on a Brazilian ABNT2 keyboard: letters, digits, space and punctuation at
 * their physical positions, `ç`, and accented letters as dead key + letter (á = ´ then a). Characters with no key
 * (emoji, other scripts) carry only their text, with an empty code and key code 0.
 */
export function keyDescriptor(ch: string): KeyDescriptor {
  const letter = letterStroke(ch);
  if (letter) return letter;
  if (/^[0-9]$/.test(ch))
    return { key: ch, code: `Digit${ch}`, windowsVirtualKeyCode: ch.charCodeAt(0), shift: false };
  if (ch === " ") return { key: " ", code: "Space", windowsVirtualKeyCode: 32, shift: false };
  const symbol = ABNT2_SYMBOLS[ch];
  if (symbol)
    return { key: ch, code: symbol[0], windowsVirtualKeyCode: symbol[1], shift: symbol[2] };
  const [base, mark, ...extra] = Array.from(ch.normalize("NFD"));
  const dead = mark && extra.length === 0 ? COMBINING_TO_DEAD[mark] : undefined;
  const baseStroke = base ? letterStroke(base) : undefined;
  if (dead && baseStroke) return { ...baseStroke, key: ch, dead, releaseKey: base };
  return { key: ch, code: "", windowsVirtualKeyCode: 0, shift: false };
}

type KeySend = (params: Record<string, unknown>) => Promise<unknown>;

/**
 * Navegador Real: `nativeVirtualKeyCode` is the operating system's own key code. On Windows it equals the Windows
 * virtual key; macOS (and Linux) use different numbering, and a wrong native code there is worse than none, so the
 * field is only sent on Windows (Puppeteer and Playwright never send it). Set once at startup from
 * `chrome.runtime.getPlatformInfo()`.
 */
let sendNativeKeyCodes = true;

export function setKeyboardPlatform(os: string | undefined): void {
  sendNativeKeyCodes = os === undefined || os === "win";
}

const native = (code: number): { nativeVirtualKeyCode?: number } =>
  sendNativeKeyCodes ? { nativeVirtualKeyCode: code } : {};

/** One native key press (rawKeyDown + keyUp) such as Backspace, with human hold time. */
export async function pressKeyHumanly(
  human: HumanInput,
  send: KeySend,
  key: { key: string; code: string; windowsVirtualKeyCode: number },
  signal?: AbortSignal,
): Promise<void> {
  await send({ type: "rawKeyDown", ...key, ...native(key.windowsVirtualKeyCode) });
  try {
    await human.sleep(humanTiming.keyHoldMs(human.rng), signal);
  } finally {
    await send({ type: "keyUp", ...key, ...native(key.windowsVirtualKeyCode) });
  }
}

export const BACKSPACE = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };

/** Above this many characters `typeHumanly` switches to a fast typist's cadence. */
export const FAST_TYPING_THRESHOLD = 80;
/**
 * At most this many characters are typed key by key; the remainder is inserted in one native `insertText`, so a long
 * description stays well inside the 30 s tool timeout (key events also pay per-event guard round trips).
 */
export const MAX_KEYED_CHARS = 120;

/**
 * Type text one key at a time: keyDown (with text) + keyUp per character, Shift held around uppercase letters,
 * human hold and inter-key gaps. `insertText` receives line breaks (a native Enter can submit a form, so
 * upstream's insertText semantics are kept for them) and, for long texts, everything after `MAX_KEYED_CHARS`.
 */
export async function typeHumanly(
  human: HumanInput,
  send: KeySend,
  text: string,
  insertText: (text: string) => Promise<unknown>,
  signal?: AbortSignal,
): Promise<void> {
  const shift = { key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16 };
  const chars = Array.from(text.replace(/\r\n?/g, "\n"));
  const keyed = chars.slice(0, MAX_KEYED_CHARS);
  const rest = chars.slice(MAX_KEYED_CHARS).join("");
  // Longer texts use a fast typist's cadence.
  const fast = chars.length > FAST_TYPING_THRESHOLD;
  const gap = () => (fast ? 25 + human.rng() * 45 : humanTiming.interKeyMs(human.rng));
  const hold = () => (fast ? 18 + human.rng() * 27 : humanTiming.keyHoldMs(human.rng));
  let first = true;
  for (const ch of keyed) {
    signal?.throwIfAborted();
    if (!first) await human.sleep(gap(), signal);
    first = false;
    if (ch === "\n") {
      await insertText("\n");
      continue;
    }
    const d = keyDescriptor(ch);
    // A stroke without text (Shift, a dead key) is a rawKeyDown/keyUp pair, Shift held around it when needed.
    const pressBare = async (stroke: KeyStroke) => {
      const fields = {
        key: stroke.key,
        code: stroke.code,
        windowsVirtualKeyCode: stroke.windowsVirtualKeyCode,
        ...native(stroke.windowsVirtualKeyCode),
        modifiers: stroke.shift ? 8 : 0,
      };
      if (stroke.shift) await send({ type: "rawKeyDown", ...shift, ...native(16), modifiers: 8 });
      await send({ type: "rawKeyDown", ...fields });
      try {
        await human.sleep(hold(), signal);
      } finally {
        await send({ type: "keyUp", ...fields });
        if (stroke.shift) await send({ type: "keyUp", ...shift, ...native(16), modifiers: 0 });
      }
    };
    if (d.dead) {
      await pressBare(d.dead);
      await human.sleep(gap(), signal);
    }
    const modifiers = d.shift ? 8 : 0;
    if (d.shift) await send({ type: "rawKeyDown", ...shift, ...native(16), modifiers: 8 });
    const fields = {
      key: d.key,
      code: d.code,
      windowsVirtualKeyCode: d.windowsVirtualKeyCode,
      ...native(d.windowsVirtualKeyCode),
      modifiers,
    };
    await send({
      type: "keyDown",
      ...fields,
      text: ch,
      unmodifiedText: d.shift ? ch.toLowerCase() : ch,
    });
    try {
      await human.sleep(hold(), signal);
    } finally {
      await send({ type: "keyUp", ...fields, key: d.releaseKey ?? d.key });
      if (d.shift) await send({ type: "keyUp", ...shift, ...native(16), modifiers: 0 });
    }
  }
  if (rest) {
    signal?.throwIfAborted();
    await human.sleep(gap(), signal);
    await insertText(rest);
  }
}

export const abortableSleep: Sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException("aborted", "AbortError"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export function createHumanInput(
  rng: Rng = Math.random,
  sleep: Sleep = abortableSleep,
): HumanInput {
  return { rng, sleep, pointer: new Map(), now: () => performance.now() };
}

/**
 * Dispatch a human pointer path ending exactly on `to`. `send` dispatches one `Input.dispatchMouseEvent`
 * params object through the caller's guarded runner.
 */
export async function moveHumanly(
  human: HumanInput,
  tabId: number,
  to: Point,
  send: (params: Record<string, unknown>) => Promise<unknown>,
  extra: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<void> {
  const from = human.pointer.get(tabId) ?? entryPoint(to, human.rng);
  const path = humanPath(from, to, human.rng);
  const started = human.now();
  for (let i = 0; i < path.length; i++) {
    signal?.throwIfAborted();
    const point = path[i]!;
    const sentAt = human.now();
    await send({ type: "mouseMoved", x: point.x, y: point.y, ...extra });
    human.pointer.set(tabId, point);
    if (i === path.length - 1) break;
    // Chrome acknowledges a mouse move only after the next rendered frame. In a minimized or throttled window that
    // takes ~1 s per move, and a 40-point path would blow the 30 s tool timeout. When a move is slow, or the path
    // runs over budget, go straight to the target (a real pointer would not be moving there either).
    if (human.now() - sentAt > SLOW_MOVE_ACK_MS || human.now() - started > PATH_BUDGET_MS) {
      signal?.throwIfAborted();
      await send({ type: "mouseMoved", x: to.x, y: to.y, ...extra });
      human.pointer.set(tabId, { ...to });
      return;
    }
    await human.sleep(humanTiming.stepMs(human.rng), signal);
  }
}

/** A mouse move acknowledged slower than this means the window is not rendering frames (minimized/throttled). */
export const SLOW_MOVE_ACK_MS = 120;
/** Upper bound for one pointer path, whatever the frame rate (a normal 60-point path takes up to ~1.3 s). */
export const PATH_BUDGET_MS = 2000;
