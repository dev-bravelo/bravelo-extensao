import { SHORT_INSTANCE_ID_PATTERN } from "./instance-id";

/**
 * Navegador Real: lets the agent name this browser, after agreeing on the name with the user.
 *
 * The official `bsk` has no command for it, so the agent navigates its own window to
 * `chrome-extension://<this extension>/profile-name?name=<name>`. Only the `tool.navigate` request is read:
 * a link on a page cannot reach it. The name is the same one the popup edits.
 */
export const MAX_LABEL_LENGTH = 48;
const PROFILE_NAME_PATH = "/profile-name";
const RETRY_MS = 500;

export function requestedProfileName(
  url: string | undefined,
  extensionUrl: string,
): { name: string } | { error: string } | undefined {
  if (!url || !URL.canParse(url)) return undefined;
  const asked = new URL(url);
  const own = new URL(extensionUrl);
  if (asked.protocol !== own.protocol || asked.host !== own.host) return undefined;
  if (asked.pathname !== PROFILE_NAME_PATH) return undefined;
  const name = (asked.searchParams.get("name") ?? "").trim();
  if (!name || Array.from(name).length > MAX_LABEL_LENGTH)
    return { error: `profile name must have 1 to ${MAX_LABEL_LENGTH} characters` };
  if (/\p{Cc}/u.test(name)) return { error: "profile name must not have control characters" };
  if (SHORT_INSTANCE_ID_PATTERN.test(name))
    return { error: "profile name must not look like an instance id" };
  return { name };
}

let timer: ReturnType<typeof setInterval> | undefined;

/** The name travels in the opening handshake, so it needs a reconnect, which must never cut a running task. */
export function applyWhenIdle(
  runWhenIdle: (operation: () => Promise<void>) => Promise<boolean>,
  apply: () => Promise<void>,
): void {
  if (timer) return;
  timer = setInterval(() => {
    void runWhenIdle(apply)
      .then((done) => {
        if (!done) return;
        clearInterval(timer);
        timer = undefined;
      })
      .catch((err) => console.error("[nr] profile name update failed", err));
  }, RETRY_MS);
}
