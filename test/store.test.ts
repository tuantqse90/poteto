import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { allowToday, readShare, refundAsk, resetStore, saveFeedback, saveShare, session, spendAsk } from "../src/store";

const env = { ...process.env };
beforeEach(() => { process.env.DB_PATH = ":memory:"; process.env.FREE_ASKS = "2"; delete process.env.UNLIMITED_ASKS; resetStore(); });
afterEach(() => { resetStore(); process.env = { ...env }; });

describe("sessions", () => {
  it("a session gets FREE_ASKS asks, then none; a failed answer gives its ask back", () => {
    expect(session("web:aaaaaaaa")).toEqual({ id: "web:aaaaaaaa", freeLeft: 2, unlimited: false });
    expect(spendAsk("web:aaaaaaaa")).toEqual({ ok: true, source: "free" });
    expect(spendAsk("web:aaaaaaaa")).toEqual({ ok: true, source: "free" });
    expect(spendAsk("web:aaaaaaaa")).toEqual({ ok: false });
    expect(session("web:aaaaaaaa").freeLeft).toBe(0);
    refundAsk("web:aaaaaaaa", "free");
    expect(session("web:aaaaaaaa").freeLeft).toBe(1);
    expect(session("web:bbbbbbbb").freeLeft).toBe(2);
  });
  it("UNLIMITED_ASKS=1 lifts the limit and spends nothing", () => {
    process.env.UNLIMITED_ASKS = "1";
    for (let i = 0; i < 5; i++) expect(spendAsk("web:cccccccc")).toEqual({ ok: true, source: "unlimited" });
    expect(session("web:cccccccc")).toMatchObject({ freeLeft: 2, unlimited: true });
  });
});

describe("shared chats and feedback", () => {
  it("a shared chat reads back by its id; an unknown id is null", () => {
    const id = saveShare("web:aaaaaaaa", JSON.stringify({ title: "t" }))!;
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(readShare(id)).toBe('{"title":"t"}');
    expect(readShare("000000000000")).toBeNull();
  });
  it("at most 50 shared chats a session a day", () => {
    for (let i = 0; i < 50; i++) expect(saveShare("web:dddddddd", "{}")).not.toBeNull();
    expect(saveShare("web:dddddddd", "{}")).toBeNull();
    expect(saveShare("web:eeeeeeee", "{}")).not.toBeNull();
  });
  it("feedback takes the last click per question without throwing", () => {
    saveFeedback("web:aaaaaaaa", "q", "up");
    saveFeedback("web:aaaaaaaa", "q", "down");
  });
});

describe("daily caps", () => {
  it("counts asks per key and per UTC day, and refuses at the cap", () => {
    const day1 = Date.UTC(2026, 11, 15, 10), day2 = Date.UTC(2026, 11, 16, 0, 0, 1);
    expect(allowToday("ip:1.2.3.4", 2, day1)).toBe(true);
    expect(allowToday("ip:1.2.3.4", 2, day1)).toBe(true);
    expect(allowToday("ip:1.2.3.4", 2, day1)).toBe(false);
    expect(allowToday("ip:5.6.7.8", 2, day1)).toBe(true);
    expect(allowToday("ip:1.2.3.4", 2, day2)).toBe(true);
  });
});
