/**
 * Navegador Real: anti-bot circuit breaker.
 *
 * When a tab lands on a site's bot-verification page (Shopee `/verify/traffic/error`, captcha), every further
 * automated action on that site extends the account's risk mark. On 2026-12-05 retries produced 7 blocks in one day.
 * The breaker records the trip in `chrome.storage.local` (so it survives service-worker restarts and applies to every
 * session) and refuses page-changing tools on that site until the cooldown ends. Reads stay allowed. It is a default
 * with an override (the `antiBotBreaker` preference), not a hard limit.
 */
import type { StorageBackend } from "./instance-id";

export const ANTIBOT_STORAGE_KEY = "nr_antibot_breaker";
export const DEFAULT_ANTIBOT_COOLDOWN_MS = 60 * 60 * 1000;

interface AntiBotRule {
  scope: string;
  host: RegExp;
  verifyPath: RegExp;
}

export const ANTIBOT_RULES: readonly AntiBotRule[] = [
  {
    scope: "shopee",
    host: /(^|\.)shopee\.(com\.br|com|co\.id|sg|com\.my|ph|vn|co\.th|tw|cl|com\.co|com\.mx)$/i,
    verifyPath: /^\/verify\/(traffic|captcha)/i,
  },
];

/** Page actions paused on a tripped site (reads, tab management and leaving the site stay allowed). */
const GATED_PAGE_ACTIONS = new Set([
  "tool.click",
  "tool.hover",
  "tool.drag",
  "tool.wheel",
  "tool.scroll_to",
  "tool.focus",
  "tool.blur",
  "tool.fill",
  "tool.press",
  "tool.select",
  "tool.upload",
  "tool.evaluate",
  "tool.download",
  "tool.dialog_accept",
  "tool.dialog_dismiss",
]);
const GATED_HISTORY = new Set(["tool.reload", "tool.navigate_back", "tool.navigate_forward"]);

/** True for the tools the breaker may pause. */
export function isAntiBotGated(method: string): boolean {
  return (
    method === "tool.navigate" ||
    method === "tool.tab_create" ||
    GATED_PAGE_ACTIONS.has(method) ||
    GATED_HISTORY.has(method)
  );
}

/** Tools judged only by their destination URL (no current page involved). */
export function isAntiBotDestinationTool(method: string): boolean {
  return method === "tool.navigate" || method === "tool.tab_create";
}

/**
 * URL the breaker must check for this tool, or undefined when the tool is never gated.
 * `navigate` is judged by its destination, so leaving a tripped site is always possible.
 */
export function antiBotGatedUrl(
  method: string,
  params: { url?: unknown } | undefined,
  currentUrl: string | undefined,
): string | undefined {
  if (isAntiBotDestinationTool(method))
    return typeof params?.url === "string" ? params.url : undefined;
  if (GATED_PAGE_ACTIONS.has(method) || GATED_HISTORY.has(method)) return currentUrl;
  return undefined;
}

export interface AntiBotTrip {
  scope: string;
  url: string;
  trippedAt: number;
  until: number;
}

type TripState = Record<string, AntiBotTrip>;

function parse(url: string | undefined): URL | undefined {
  if (!url) return undefined;
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/** Scope of the site a URL belongs to, if a rule covers it. */
export function antiBotScope(url: string | undefined): string | undefined {
  const parsed = parse(url);
  if (!parsed) return undefined;
  return ANTIBOT_RULES.find((rule) => rule.host.test(parsed.hostname))?.scope;
}

/** Scope whose verification page this URL is, if any. */
export function antiBotVerificationScope(url: string | undefined): string | undefined {
  const parsed = parse(url);
  if (!parsed) return undefined;
  return ANTIBOT_RULES.find(
    (rule) => rule.host.test(parsed.hostname) && rule.verifyPath.test(parsed.pathname),
  )?.scope;
}

export class AntiBotBreaker {
  constructor(
    private readonly storage: StorageBackend,
    private readonly cooldownMs = DEFAULT_ANTIBOT_COOLDOWN_MS,
    private readonly now: () => number = Date.now,
  ) {}

  private async state(): Promise<TripState> {
    const items = await this.storage.get(ANTIBOT_STORAGE_KEY);
    const value = items[ANTIBOT_STORAGE_KEY];
    return value && typeof value === "object" ? (value as TripState) : {};
  }

  /** Record a trip when `url` is a verification page. Returns the trip that is now active, if any. */
  async observe(url: string | undefined): Promise<AntiBotTrip | undefined> {
    const scope = antiBotVerificationScope(url);
    if (!scope || !url) return undefined;
    const state = await this.state();
    const at = this.now();
    const trip: AntiBotTrip = { scope, url, trippedAt: at, until: at + this.cooldownMs };
    await this.storage.set({ [ANTIBOT_STORAGE_KEY]: { ...state, [scope]: trip } });
    return trip;
  }

  /** The active trip for the site of `url` (tripping first if `url` itself is a verification page). */
  async check(url: string | undefined): Promise<AntiBotTrip | undefined> {
    const observed = await this.observe(url);
    if (observed) return observed;
    const scope = antiBotScope(url);
    if (!scope) return undefined;
    const trip = (await this.state())[scope];
    return trip && trip.until > this.now() ? trip : undefined;
  }

  async clear(scope?: string): Promise<void> {
    if (scope === undefined) {
      await this.storage.set({ [ANTIBOT_STORAGE_KEY]: {} });
      return;
    }
    const state = await this.state();
    delete state[scope];
    await this.storage.set({ [ANTIBOT_STORAGE_KEY]: state });
  }
}

export function antiBotRefusal(trip: AntiBotTrip) {
  const at = new Date(trip.trippedAt).toISOString();
  const until = new Date(trip.until).toISOString();
  return {
    code: "permission_denied" as const,
    message: `Anti-bot verification detected on ${trip.scope} at ${at}; page actions there are paused until ${until} (Bravelo breaker). Wait for the cooldown, use an API or spreadsheet route, or turn the breaker off in the extension popup.`,
    // `reason` is a closed protocol enum; the breaker identifies itself with an extra field instead.
    data: {
      breaker: "antibot",
      effect_state: "none" as const,
      phase: "precondition",
      scope: trip.scope,
      until,
    },
  };
}
