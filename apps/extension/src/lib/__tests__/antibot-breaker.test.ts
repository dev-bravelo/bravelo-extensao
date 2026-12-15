import { describe, expect, it } from "vitest";
import {
  ANTIBOT_STORAGE_KEY,
  AntiBotBreaker,
  antiBotGatedUrl,
  antiBotRefusal,
  antiBotScope,
  antiBotVerificationScope,
  isAntiBotGated,
} from "../antibot-breaker";

function memoryStorage() {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (key: string) => ({ [key]: data[key] }),
    set: async (items: Record<string, unknown>) => {
      Object.assign(data, items);
    },
  };
}

describe("anti-bot scopes", () => {
  it("recognizes Shopee verification pages, not ordinary pages", () => {
    expect(antiBotVerificationScope("https://shopee.com.br/verify/traffic/error?home_url=x")).toBe(
      "shopee",
    );
    expect(antiBotVerificationScope("https://shopee.co.id/verify/captcha")).toBe("shopee");
    expect(
      antiBotVerificationScope("https://seller.shopee.com.br/portal/marketing"),
    ).toBeUndefined();
    expect(antiBotVerificationScope("https://example.com/verify/traffic/error")).toBeUndefined();
    expect(antiBotScope("https://seller.shopee.com.br/portal")).toBe("shopee");
    expect(antiBotScope("https://notshopee.com.br/")).toBeUndefined();
    expect(antiBotScope("not a url")).toBeUndefined();
  });
});

describe("which tools the breaker gates", () => {
  const shop = "https://seller.shopee.com.br/portal";
  it("gates page actions and history on the current page", () => {
    for (const m of ["tool.click", "tool.fill", "tool.press", "tool.evaluate", "tool.reload"]) {
      expect(isAntiBotGated(m)).toBe(true);
      expect(antiBotGatedUrl(m, {}, shop)).toBe(shop);
    }
  });
  it("judges navigate by its destination, so leaving the site stays possible", () => {
    expect(antiBotGatedUrl("tool.navigate", { url: "https://example.com/" }, shop)).toBe(
      "https://example.com/",
    );
    expect(antiBotGatedUrl("tool.navigate", { url: shop }, "https://example.com/")).toBe(shop);
    expect(antiBotGatedUrl("tool.navigate", {}, shop)).toBeUndefined();
  });
  it("never gates reads or tab management", () => {
    for (const m of [
      "tool.read",
      "tool.snapshot",
      "tool.observe",
      "tool.tab_close",
      "tool.tab_return",
      "tool.session_stop",
    ]) {
      expect(isAntiBotGated(m)).toBe(false);
      expect(antiBotGatedUrl(m, {}, shop)).toBeUndefined();
    }
  });
});

describe("AntiBotBreaker", () => {
  it("trips on a verification page, blocks the whole site during the cooldown and releases after it", async () => {
    let now = 1_000_000;
    const storage = memoryStorage();
    const breaker = new AntiBotBreaker(storage, 60_000, () => now);
    expect(await breaker.check("https://seller.shopee.com.br/portal")).toBeUndefined();
    const trip = await breaker.observe("https://shopee.com.br/verify/traffic/error");
    expect(trip).toMatchObject({ scope: "shopee", trippedAt: 1_000_000, until: 1_060_000 });
    expect(await breaker.check("https://seller.shopee.com.br/portal/marketing")).toMatchObject({
      scope: "shopee",
    });
    expect(await breaker.check("https://example.com/")).toBeUndefined();
    now += 60_001;
    expect(await breaker.check("https://seller.shopee.com.br/portal")).toBeUndefined();
  });

  it("persists across instances (service worker restart) and can be cleared", async () => {
    const storage = memoryStorage();
    await new AntiBotBreaker(storage).observe("https://shopee.com.br/verify/traffic/error");
    expect(storage.data[ANTIBOT_STORAGE_KEY]).toBeDefined();
    const second = new AntiBotBreaker(storage);
    expect(await second.check("https://seller.shopee.com.br/")).toBeDefined();
    await second.clear("shopee");
    expect(await second.check("https://seller.shopee.com.br/")).toBeUndefined();
  });

  it("trips from check() when the current page itself is a verification page", async () => {
    const breaker = new AntiBotBreaker(memoryStorage());
    expect(await breaker.check("https://shopee.com.br/verify/traffic/error")).toMatchObject({
      scope: "shopee",
    });
  });

  it("builds a non-dispatched refusal with the scope and the release time", () => {
    const refusal = antiBotRefusal({ scope: "shopee", url: "u", trippedAt: 0, until: 3_600_000 });
    expect(refusal).toMatchObject({
      code: "permission_denied",
      data: { breaker: "antibot", effect_state: "none", phase: "precondition", scope: "shopee" },
    });
    expect(refusal.message).toContain("1970-01-01T01:00:00.000Z");
  });
});
