import type { InteractionPolicy } from "@/transport/types";
import { defaultStorage, type StorageBackend } from "./instance-id";

export interface InteractionPreferences {
  confirmTabBorrow: boolean;
  requestHelpEnabled: boolean;
  openAgentWindowMinimized: boolean;
  /**
   * Navegador Real: keep controlled pages visible and focused for the whole session (persistent CDP focus
   * emulation) instead of waking them for ~170 ms per action. A hidden page that flashes visible on every
   * click is a strong automation signal. Off restores upstream behavior, where cooperation drops the lease
   * so the page receives real focus/blur events.
   */
  keepPageVisible: boolean;
  /**
   * Navegador Real: human pointer paths, press timing, per-key typing and wheel notches for click, hover, wheel and
   * fill. Off restores upstream's instant input (faster, but a teleporting pointer and pasted text are tells).
   */
  humanInput: boolean;
  /**
   * Navegador Real: pause page-changing tools on a site for 60 min after one of its tabs lands on a bot-verification
   * page (Shopee `/verify/traffic`), so agents stop extending the account's risk mark. Reads stay allowed.
   */
  antiBotBreaker: boolean;
  /**
   * Navegador Real: run the extension's page scripts (evaluate and the internal click/fill/select helpers) in an
   * isolated world the page cannot observe. Off restores main-world execution (needed only for web components whose
   * value lives in page JavaScript, or scripts that must read page globals without the `"use main world";` directive).
   */
  isolatedPageScripts: boolean;
}

export const INTERACTION_STORAGE_KEY = "bsk_interaction_preferences";
/**
 * Navegador Real: a fresh install starts as an unattended operator on the user's own browser — borrow tabs without
 * asking, finish alone instead of asking for help, and open background Agent Windows minimized so they do not take
 * the screen (human input keeps its pointer path there while `keepPageVisible` is on). Upstream starts with
 * confirmation and help on and windows unminimized. A stored choice always wins; only a missing key takes the default.
 */
export const DEFAULT_INTERACTION_PREFERENCES: InteractionPreferences = {
  confirmTabBorrow: false,
  requestHelpEnabled: false,
  openAgentWindowMinimized: true,
  keepPageVisible: true,
  humanInput: true,
  antiBotBreaker: true,
  isolatedPageScripts: true,
};

export function normalizeInteractionPreferences(value: unknown): InteractionPreferences {
  const prefs = value as Partial<InteractionPreferences> | null | undefined;
  return {
    confirmTabBorrow: prefs?.confirmTabBorrow === true,
    requestHelpEnabled: prefs?.requestHelpEnabled === true,
    openAgentWindowMinimized: prefs?.openAgentWindowMinimized !== false,
    keepPageVisible: prefs?.keepPageVisible !== false,
    humanInput: prefs?.humanInput !== false,
    antiBotBreaker: prefs?.antiBotBreaker !== false,
    isolatedPageScripts: prefs?.isolatedPageScripts !== false,
  };
}

export function interactionPolicy(
  preferences: Pick<InteractionPreferences, "confirmTabBorrow" | "requestHelpEnabled">,
): InteractionPolicy {
  return {
    borrow_confirmation: preferences.confirmTabBorrow ? "always" : "never",
    request_help: preferences.requestHelpEnabled ? "enabled" : "disabled",
  };
}

/**
 * Policy while storage has not answered (first read pending or failed): the user's choice is unknown, so both prompts
 * stay on instead of assuming the unattended install default. A successful read, even of an empty store, replaces it.
 */
export const UNREAD_INTERACTION_PREFERENCES: InteractionPreferences = {
  ...DEFAULT_INTERACTION_PREFERENCES,
  confirmTabBorrow: true,
  requestHelpEnabled: true,
};

/** Shared by the popup and background; subscribe before reading to avoid stale initialization. */
export class InteractionPreferenceStore {
  private value = { ...UNREAD_INTERACTION_PREFERENCES };
  private readonly listeners = new Set<(value: InteractionPreferences) => void>();
  private initialization?: Promise<void>;
  private listening = false;
  private loaded = false;
  private revision = 0;

  constructor(private readonly storage: StorageBackend = defaultStorage()) {}

  get(): InteractionPreferences {
    return { ...this.value };
  }

  subscribe(listener: (value: InteractionPreferences) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private publish(value: unknown): void {
    const next = normalizeInteractionPreferences(value);
    this.loaded = true;
    this.revision += 1;
    if (
      next.confirmTabBorrow === this.value.confirmTabBorrow &&
      next.requestHelpEnabled === this.value.requestHelpEnabled &&
      next.openAgentWindowMinimized === this.value.openAgentWindowMinimized &&
      next.keepPageVisible === this.value.keepPageVisible &&
      next.humanInput === this.value.humanInput &&
      next.antiBotBreaker === this.value.antiBotBreaker &&
      next.isolatedPageScripts === this.value.isolatedPageScripts
    )
      return;
    this.value = next;
    for (const listener of this.listeners) listener(this.get());
  }

  async ready(): Promise<void> {
    if (this.loaded) return;
    if (this.initialization) return this.initialization;
    if (!this.listening) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local" || !changes[INTERACTION_STORAGE_KEY]) return;
        this.publish(changes[INTERACTION_STORAGE_KEY].newValue);
      });
      this.listening = true;
    }
    const revision = this.revision;
    this.initialization = this.storage
      .get(INTERACTION_STORAGE_KEY)
      .then(
        (items) => {
          if (revision === this.revision) this.publish(items[INTERACTION_STORAGE_KEY]);
        },
        (error) => {
          if (!this.loaded) throw error;
        },
      )
      .finally(() => {
        // A failed initial read must not poison future requests or add another listener.
        this.initialization = undefined;
      });
    return this.initialization;
  }

  /** Runtime reads preserve the current policy on failure; popup reads and writes remain strict. */
  async readyOrFallback(): Promise<void> {
    try {
      await this.ready();
    } catch (error) {
      console.warn(
        "[bsk] interaction preferences unavailable; retaining the current policy",
        error,
      );
    }
  }

  async set(value: InteractionPreferences): Promise<void> {
    await this.ready();
    const normalized = normalizeInteractionPreferences(value);
    const revision = this.revision;
    await this.storage.set({ [INTERACTION_STORAGE_KEY]: normalized });
    if (revision === this.revision) this.publish(normalized);
  }
}

export const interactionPreferences = new InteractionPreferenceStore();
