/**
 * The app lock, without React (design doc, "Login methods": after the first
 * sign-in, parents and teachers open the app with a 4-digit PIN or their
 * fingerprint). The session itself stays as it is: the lock only stands in
 * front of it on this device.
 *
 * - The PIN is kept salted and hashed, on this device only, with whose it is.
 * - The app locks when it opens and after 5 minutes away.
 * - Five wrong PINs in a row sign the person out, so a guesser gets nowhere:
 *   they sign in again with their mobile number and a code.
 * - Signing out (or being signed out) removes the PIN with the session.
 */

export const PIN_LENGTH = 4;
export const MAX_TRIES = 5;
/** away this long (in the background), the app asks for the PIN again */
export const AWAY_MS = 5 * 60_000;

export type LockRecord = { v: 1; userId: string; salt: string; hash: string; biometrics: boolean; failed: number };

/** What the phone can unlock with besides the PIN: null when it has no sensor or nothing is enrolled. */
export type Biometric = "fingerprint" | "face" | null;

/** Why the lock signed the person out, for the first screen to say. */
export type LockEnded = "tries" | "forgot";

export type LockState = {
  /** the saved lock has been read (until then nothing signed-in is shown) */
  ready: boolean;
  /** the PIN set on this device, if any */
  rec: LockRecord | null;
  locked: boolean;
  bio: Biometric;
  /** who has been offered a PIN after signing in, so it's asked once */
  offeredTo: string | null;
  ended: LockEnded | null;
};

export type LockDeps = {
  load(name: "lock" | "lockOffered"): Promise<string | null>;
  save(name: "lock" | "lockOffered", value: string | null): Promise<void>;
  /** what the phone offers (asked once at start) */
  biometric(): Promise<Biometric>;
  /** the phone's own fingerprint or face prompt: true when it says it's them */
  prompt(): Promise<boolean>;
  signOut(): Promise<void>;
  now?: () => number;
  salt?: () => string;
};

// ---------------------------------------------------------------- the PIN

/** SHA-256 of an ASCII string, as hex (Hermes has no Web Crypto, and a PIN needs no more). */
export function sha256(text: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74,
    0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
    0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e,
    0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
    0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) throw new Error("sha256 here takes ASCII only");
    bytes.push(code);
  }
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 0xff);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array<number>(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++)
      w[i] = (bytes[off + i * 4]! << 24) | (bytes[off + i * 4 + 1]! << 16) | (bytes[off + i * 4 + 2]! << 8) | bytes[off + i * 4 + 3]!;
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i]! + w[i]!) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0]! + a) | 0;
    h[1] = (h[1]! + b) | 0;
    h[2] = (h[2]! + c) | 0;
    h[3] = (h[3]! + d) | 0;
    h[4] = (h[4]! + e) | 0;
    h[5] = (h[5]! + f) | 0;
    h[6] = (h[6]! + g) | 0;
    h[7] = (h[7]! + hh) | 0;
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

/** The PIN as kept: salted, and hashed many times over so the stored value is slow to try PINs against. */
export function hashPin(pin: string, salt: string, rounds = 500): string {
  let out = `${salt}:${pin}`;
  for (let i = 0; i < rounds; i++) out = sha256(`${salt}:${out}`);
  return out;
}

export function randomSalt(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Why a new PIN won't do, or null: four digits, not one digit four times, not a straight run. */
export function weakPin(pin: string): "length" | "same" | "run" | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return "length";
  if (new Set(pin).size === 1) return "same";
  const steps = new Set(
    pin
      .split("")
      .map((d, i) => (i ? (Number(d) - Number(pin[i - 1]) + 10) % 10 : null))
      .filter((s) => s !== null),
  );
  if (steps.size === 1 && (steps.has(1) || steps.has(9))) return "run";
  return null;
}

export function parseLock(raw: string | null): LockRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<LockRecord>;
    if (r.v !== 1 || typeof r.userId !== "string" || typeof r.salt !== "string" || typeof r.hash !== "string") return null;
    return { v: 1, userId: r.userId, salt: r.salt, hash: r.hash, biometrics: r.biometrics === true, failed: Number.isInteger(r.failed) ? r.failed! : 0 };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the lock

export type PinResult = { ok: true } | { ok: false; left: number };

/** The app's lock: a state the screens subscribe to, and what they can do with it. */
export function createAppLock(d: LockDeps) {
  const now = d.now ?? Date.now;
  const salt = d.salt ?? randomSalt;
  let state: LockState = { ready: false, rec: null, locked: false, bio: null, offeredTo: null, ended: null };
  const listeners = new Set<() => void>();
  let awayAt: number | null = null;
  let started: Promise<void> | null = null;
  /** the signed-in person, as the session last said */
  let userId: string | null | undefined;

  function set(next: Partial<LockState>) {
    state = { ...state, ...next };
    for (const fn of listeners) fn();
  }

  async function keep(rec: LockRecord | null) {
    set({ rec });
    await d.save("lock", rec ? JSON.stringify(rec) : null);
  }

  /** The session changed: a different person or none means this device's PIN goes. */
  async function follow() {
    if (!state.ready || userId === undefined) return;
    if (state.rec && state.rec.userId !== userId) {
      set({ locked: false });
      await keep(null);
    }
  }

  /** Too many wrong tries, or a forgotten PIN: sign in again from the start. */
  async function end(why: LockEnded) {
    set({ ended: why });
    await keep(null);
    set({ locked: false });
    await d.signOut();
  }

  async function check(pin: string): Promise<PinResult> {
    const rec = state.rec;
    if (!rec) return { ok: true };
    if (hashPin(pin, rec.salt) === rec.hash) {
      if (rec.failed) await keep({ ...rec, failed: 0 });
      return { ok: true };
    }
    const failed = rec.failed + 1;
    if (failed >= MAX_TRIES) {
      await end("tries");
      return { ok: false, left: 0 };
    }
    await keep({ ...rec, failed });
    return { ok: false, left: MAX_TRIES - failed };
  }

  return {
    getState: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },

    /** On launch: read the saved PIN; a saved one locks the app until it's given. */
    start() {
      started ??= (async () => {
        const [raw, offeredTo, bio] = await Promise.all([d.load("lock"), d.load("lockOffered"), d.biometric().catch(() => null)]);
        const rec = parseLock(raw);
        set({ ready: true, rec, locked: rec !== null, offeredTo, bio });
        await follow();
      })();
      return started;
    },

    /** The session said who is signed in (null: nobody). */
    async session(who: string | null) {
      userId = who;
      if (who === null && state.ready && state.rec) {
        set({ locked: false });
        await keep(null);
      }
      if (who !== null && state.ended) set({ ended: null });
      await follow();
    },

    /** The app went to the background or came back. */
    appState(s: "active" | "background" | "inactive" | string) {
      if (s === "background") awayAt ??= now();
      if (s === "active") {
        if (awayAt !== null && state.rec && now() - awayAt >= AWAY_MS) set({ locked: true });
        awayAt = null;
      }
    },

    /** The lock screen's PIN. */
    async unlock(pin: string): Promise<PinResult> {
      const r = await check(pin);
      if (r.ok) set({ locked: false });
      return r;
    },

    /** The phone's fingerprint or face prompt, when the person turned it on. */
    async unlockWithBiometric(): Promise<boolean> {
      if (!state.rec?.biometrics || !state.bio) return false;
      const ok = await d.prompt().catch(() => false);
      if (ok) {
        if (state.rec.failed) await keep({ ...state.rec, failed: 0 });
        set({ locked: false });
      }
      return ok;
    },

    /** Settings: the current PIN before changing it or turning the lock off (wrong ones count, as on the lock screen). */
    checkPin: check,

    /** A new PIN (first time or changed) for the signed-in person. */
    async setPin(pin: string, biometrics = state.rec?.biometrics ?? false) {
      if (!userId) throw new Error("Sign in first");
      if (weakPin(pin)) throw new Error("A weak PIN reached setPin");
      const s = salt();
      await keep({ v: 1, userId, salt: s, hash: hashPin(pin, s), biometrics, failed: 0 });
      set({ locked: false });
    },

    /** Fingerprint on or off; turning it on asks for it once, so it's known to work. */
    async setBiometrics(on: boolean): Promise<boolean> {
      if (!state.rec) return false;
      if (on && !(state.bio && (await d.prompt().catch(() => false)))) return false;
      await keep({ ...state.rec, biometrics: on });
      return true;
    },

    async turnOff() {
      set({ locked: false });
      await keep(null);
    },

    /** Asked once after signing in; "Not now" counts. */
    async offered() {
      if (!userId) return;
      set({ offeredTo: userId });
      await d.save("lockOffered", userId);
    },

    forgot: () => end("forgot"),

    /** The first screen has shown why they were signed out. */
    seenEnded() {
      if (state.ended) set({ ended: null });
    },
  };
}

export type AppLock = ReturnType<typeof createAppLock>;
