import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AWAY_MS, MAX_TRIES, createAppLock, hashPin, parseLock, sha256, weakPin, type Biometric, type LockDeps } from "../src/lib/lock-core";

/** A lock with an in-memory store, a clock to move, and a phone whose fingerprint answers as told. */
function world(o: { saved?: Record<string, string>; bio?: Biometric; fingerprint?: boolean } = {}) {
  const saved: Record<string, string | null> = { ...o.saved };
  let t = 1_000_000;
  const signOut = vi.fn(async () => {});
  const prompt = vi.fn(async () => o.fingerprint ?? true);
  const deps: LockDeps = {
    load: async (n) => saved[n] ?? null,
    save: async (n, v) => {
      saved[n] = v;
    },
    biometric: async () => o.bio ?? null,
    prompt,
    signOut,
    now: () => t,
    salt: () => "a1b2c3",
  };
  const lock = createAppLock(deps);
  return { lock, saved, signOut, prompt, tick: (ms: number) => (t += ms) };
}

const PERSON = "6f1d5a0e-0000-4000-8000-000000000001";

async function withPin(pin = "2580", bio: Biometric = null) {
  const w = world({ bio });
  await w.lock.start();
  await w.lock.session(PERSON);
  await w.lock.setPin(pin);
  return w;
}

describe("the PIN as kept", () => {
  it("hashes like SHA-256", () => {
    for (const s of ["", "abc", "a1b2c3:2580", "x".repeat(55), "y".repeat(56), "z".repeat(64), "q".repeat(200)])
      expect(sha256(s), s.slice(0, 8)).toBe(createHash("sha256").update(s).digest("hex"));
  });

  it("keeps a salted hash, never the PIN, and a different salt gives a different hash", () => {
    const h = hashPin("2580", "a1b2c3");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("2580");
    expect(hashPin("2580", "a1b2c3")).toBe(h);
    expect(hashPin("2580", "d4e5f6")).not.toBe(h);
    expect(hashPin("2581", "a1b2c3")).not.toBe(h);
  });

  it("turns down PINs anyone would guess", () => {
    expect(weakPin("258")).toBe("length");
    expect(weakPin("25801")).toBe("length");
    expect(weakPin("25a0")).toBe("length");
    expect(weakPin("0000")).toBe("same");
    expect(weakPin("7777")).toBe("same");
    expect(weakPin("1234")).toBe("run");
    expect(weakPin("4321")).toBe("run");
    expect(weakPin("7890")).toBe("run");
    expect(weakPin("2580")).toBeNull();
    expect(weakPin("1357")).toBeNull();
    expect(weakPin("1123")).toBeNull();
  });

  it("reads back only a lock it wrote", () => {
    expect(parseLock(null)).toBeNull();
    expect(parseLock("not json")).toBeNull();
    expect(parseLock(JSON.stringify({ v: 2, userId: "u", salt: "s", hash: "h" }))).toBeNull();
    expect(parseLock(JSON.stringify({ v: 1, userId: "u", salt: "s", hash: "h" }))).toEqual({
      v: 1,
      userId: "u",
      salt: "s",
      hash: "h",
      biometrics: false,
      failed: 0,
    });
  });
});

describe("the app lock", () => {
  it("stays out of the way until a PIN is set, and is offered once", async () => {
    const w = world();
    await w.lock.start();
    await w.lock.session(PERSON);
    expect(w.lock.getState()).toMatchObject({ ready: true, rec: null, locked: false, offeredTo: null });
    await w.lock.offered();
    expect(w.lock.getState().offeredTo).toBe(PERSON);
    expect(w.saved.lockOffered).toBe(PERSON);
  });

  it("locks when the app opens with a PIN set, and opens with the right PIN", async () => {
    const first = await withPin();
    expect(first.saved.lock).not.toContain("2580");
    // the app is closed and opened again
    const w = world({ saved: { lock: first.saved.lock! } });
    expect(w.lock.getState().ready).toBe(false);
    await w.lock.start();
    expect(w.lock.getState().locked).toBe(true);
    await w.lock.session(PERSON);
    expect(await w.lock.unlock("2581")).toEqual({ ok: false, left: MAX_TRIES - 1 });
    expect(w.lock.getState().locked).toBe(true);
    expect(await w.lock.unlock("2580")).toEqual({ ok: true });
    expect(w.lock.getState().locked).toBe(false);
    // a right PIN clears the count of wrong ones
    expect(parseLock(w.saved.lock!)!.failed).toBe(0);
  });

  it("asks again after 5 minutes away, not after a quick look at another app", async () => {
    const w = await withPin();
    w.lock.appState("background");
    w.tick(AWAY_MS - 1000);
    w.lock.appState("active");
    expect(w.lock.getState().locked).toBe(false);
    w.lock.appState("background");
    w.tick(AWAY_MS);
    w.lock.appState("inactive");
    w.lock.appState("active");
    expect(w.lock.getState().locked).toBe(true);
  });

  it("counts wrong PINs across restarts, and signs out at the fifth", async () => {
    const w = await withPin();
    for (let i = 1; i <= 3; i++) expect(await w.lock.unlock("1111")).toEqual({ ok: false, left: MAX_TRIES - i });
    // closing the app doesn't start the count again
    const again = world({ saved: { lock: w.saved.lock! } });
    await again.lock.start();
    await again.lock.session(PERSON);
    expect(await again.lock.unlock("1111")).toEqual({ ok: false, left: 1 });
    expect(again.signOut).not.toHaveBeenCalled();
    expect(await again.lock.unlock("1111")).toEqual({ ok: false, left: 0 });
    expect(again.signOut).toHaveBeenCalledOnce();
    expect(again.lock.getState()).toMatchObject({ rec: null, locked: false, ended: "tries" });
    expect(again.saved.lock).toBeNull();
    // signing in again clears the message
    await again.lock.session(null);
    expect(again.lock.getState().ended).toBe("tries");
    await again.lock.session(PERSON);
    expect(again.lock.getState().ended).toBeNull();
  });

  it("forgot the PIN: signs out and removes it", async () => {
    const w = await withPin();
    await w.lock.forgot();
    expect(w.signOut).toHaveBeenCalledOnce();
    expect(w.lock.getState()).toMatchObject({ rec: null, locked: false, ended: "forgot" });
  });

  it("goes with the session: signed out, or someone else signed in", async () => {
    const w = await withPin();
    await w.lock.session(null);
    expect(w.lock.getState().rec).toBeNull();
    expect(w.saved.lock).toBeNull();

    const first = await withPin();
    const other = world({ saved: { lock: first.saved.lock! } });
    await other.lock.start();
    expect(other.lock.getState().locked).toBe(true);
    await other.lock.session("6f1d5a0e-0000-4000-8000-000000000002");
    expect(other.lock.getState()).toMatchObject({ rec: null, locked: false });
  });

  it("checks the current PIN before a change, and turns off", async () => {
    const w = await withPin();
    expect(await w.lock.checkPin("9999")).toEqual({ ok: false, left: 4 });
    expect(await w.lock.checkPin("2580")).toEqual({ ok: true });
    await w.lock.setPin("1357");
    expect(await w.lock.unlock("2580")).toEqual({ ok: false, left: 4 });
    expect(await w.lock.unlock("1357")).toEqual({ ok: true });
    await expect(w.lock.setPin("1234")).rejects.toThrow();
    await w.lock.turnOff();
    expect(w.lock.getState()).toMatchObject({ rec: null, locked: false });
  });

  it("opens with a fingerprint only when it's turned on and the phone agrees", async () => {
    const none = await withPin("2580", null);
    expect(await none.lock.setBiometrics(true)).toBe(false);
    expect(await none.lock.unlockWithBiometric()).toBe(false);

    const w = await withPin("2580", "fingerprint");
    w.lock.appState("background");
    w.tick(AWAY_MS);
    w.lock.appState("active");
    // not turned on yet: the PIN only
    expect(await w.lock.unlockWithBiometric()).toBe(false);
    expect(w.prompt).not.toHaveBeenCalled();
    expect(await w.lock.setBiometrics(true)).toBe(true);
    expect(w.prompt).toHaveBeenCalledOnce();
    expect(await w.lock.unlockWithBiometric()).toBe(true);
    expect(w.lock.getState().locked).toBe(false);

    const refused = world({ bio: "fingerprint", fingerprint: false });
    await refused.lock.start();
    await refused.lock.session(PERSON);
    await refused.lock.setPin("2580");
    expect(await refused.lock.setBiometrics(true)).toBe(false);
    expect(refused.lock.getState().rec!.biometrics).toBe(false);
  });
});
