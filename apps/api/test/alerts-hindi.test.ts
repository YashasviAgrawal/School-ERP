import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { ATTENDANCE_LABEL, CERTIFICATE_LABEL, CORRECTION_FIELD_LABEL, PAYMENT_MODE_LABEL, REQUEST_KIND_INFO, RELATION_LABEL, paidBy } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SENTENCES, WORDS } from "../src/common/hindi";
import { sayAlert, sayItem } from "../src/common/speak";
import { ConsolePushSender, PUSH_SENDER } from "../src/notify/channels";
import { NotifyService } from "../src/notify/notify.service";
import { startApp } from "./app";
import { readAlerts, type AlertHelpers } from "./error-sentences";
import { client, signIn, world, type World } from "./world";

const API = join(__dirname, "../src");

/** The files that put alerts in people's inboxes, and the helpers in them that take a title and a body. */
const ALERT_FILES: Record<string, AlertHelpers> = {
  "attendance/attendance.service.ts": {},
  "attendance/periods.service.ts": {},
  "fees/fees.service.ts": {},
  "fees/recovery.service.ts": {},
  "fees/credits.service.ts": { tell: [3, 4] },
  "link-child/link-child.service.ts": {},
  "exams/exams.service.ts": {},
  "exams/class-tests.service.ts": {},
  "syllabus/lessons.service.ts": {},
  "requests/requests.service.ts": { messages: [1, 2] },
  "privacy/privacy.service.ts": { tell: "object" },
  "notices/notices.service.ts": {},
  "calendar/calendar.service.ts": {},
  "people/certificates.service.ts": {},
  "cover/cover.service.ts": {},
};

/** Files with inbox() that aren't above: the controller only reads the inbox. */
const NOT_ALERTS = ["notices/notices.controller.ts"];

/**
 * Alert texts the reader can't follow, with where their sentences are. "as written":
 * someone's own words, shown as they wrote them.
 */
const BY_HAND: { file: string; starts: string; sentences?: string[]; why?: string }[] = [
  { file: "fees/credits.service.ts", starts: "title", why: "the tell() parameters: its calls are read" },
  { file: "fees/credits.service.ts", starts: "body", why: "the tell() parameters: its calls are read" },
  { file: "privacy/privacy.service.ts", starts: "m.title", why: "the tell() parameters: its calls are read" },
  { file: "privacy/privacy.service.ts", starts: "m.body", why: "the tell() parameters: its calls are read" },
  { file: "requests/requests.service.ts", starts: "title", why: "the messages() parameters: its calls are read" },
  { file: "requests/requests.service.ts", starts: "body", why: "the messages() parameters: its calls are read" },
  { file: "requests/requests.service.ts", starts: "note!", why: "as written: the school's reason" },
  { file: "requests/requests.service.ts", starts: "input.body", why: "as written: a reply" },
  { file: "requests/requests.service.ts", starts: "meetingWords(", why: "a time, said by the engine's date rules" },
  {
    file: "requests/requests.service.ts",
    starts: "this.summary(",
    sentences: ["{} should be: {}"],
    why: 'a certificate\'s line is "Bonafide certificate: …", one sentence per certificate (checked below)',
  },
  { file: "exams/exams.service.ts", starts: "note", why: "as written: the checker's note" },
  { file: "notices/notices.service.ts", starts: "n.title", why: "as written: a notice is the school's own words (sayItem says only its Urgent:)" },
  { file: "notices/notices.service.ts", starts: "excerpt(", why: "as written: a notice is the school's own words" },
  {
    file: "syllabus/lessons.service.ts",
    starts: "`${lines.slice",
    sentences: [
      "{} homework: {} (due {})",
      "{} homework: {}",
      "Class teacher homework: {} (due {})",
      "Class teacher homework: {}",
      "{} classwork: {}",
      "Class teacher classwork: {}",
      "{} note: {}",
      "Class teacher note: {}",
      "and {} more",
    ],
  },
  { file: "syllabus/lessons.service.ts", starts: "lines.join(", why: "the diary lines above" },
  { file: "cover/cover.service.ts", starts: "this.sentence(", sentences: ["For {}: {}."] },
  {
    file: "calendar/calendar.service.ts",
    starts: "[this.when(item)",
    sentences: ["{} to {}, at {}.", "{} to {}.", "From {}, at {}.", "From {}.", "Place: {}.", "All day."],
  },
];

/** A sentence with {} for values, still written in a source file with ${…}. */
function writtenIn(file: string, sentence: string) {
  const src = readFileSync(join(API, file), "utf8");
  const re = new RegExp(
    sentence
      .split("{}")
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\$\\{[^`]*?\\}"),
  );
  return re.test(src) || src.includes(`"${sentence}"`);
}

/** Every .ts file under src that calls inbox(). */
function inboxFiles(dir = API): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return inboxFiles(p);
    return p.endsWith(".ts") && /\.inbox\(/.test(readFileSync(p, "utf8")) && !p.endsWith("notify.service.ts") ? [relative(API, p)] : [];
  });
}

const hasLetters = (en: string) => /[A-Za-z]/.test(en.replace(/\{\}/g, ""));

describe("Hindi for every alert", () => {
  const found = Object.entries(ALERT_FILES).flatMap(([f, helpers]) => readAlerts(API, f, helpers));

  it("reads every file that sends alerts", () => {
    expect(inboxFiles().filter((f) => !(f in ALERT_FILES) && !NOT_ALERTS.includes(f))).toEqual([]);
    expect(found.filter((a) => a.kind === "sentence").length).toBeGreaterThan(80);
  });

  it("has Hindi for each alert sentence (a sentence of values alone is shown as it is)", () => {
    const missing = found
      .filter((a) => a.kind === "sentence" && hasLetters(a.text) && SENTENCES[a.text] === undefined)
      .map((a) => `${a.file}:${a.line} ${a.kind === "sentence" ? a.text : ""}`);
    expect(missing, "add each to SENTENCES in src/common/hindi.ts").toEqual([]);
  });

  it("knows where each alert it can't read gets its words", () => {
    const unknown = found.filter((a) => a.kind === "unreadable" && !BY_HAND.some((b) => b.file === a.file && a.src.startsWith(b.starts)));
    expect(
      unknown.map((a) => (a.kind === "unreadable" ? `${a.file}:${a.line} ${a.src}` : "")),
      "make it whole sentences, or list it in BY_HAND",
    ).toEqual([]);
    for (const b of BY_HAND) {
      expect(
        found.some((a) => a.kind === "unreadable" && a.file === b.file && a.src.startsWith(b.starts)),
        `${b.file} ${b.starts} is no longer there`,
      ).toBe(true);
      for (const s of b.sentences ?? []) {
        expect(SENTENCES[s], s).toBeDefined();
        expect(writtenIn(b.file, s), `"${s}" is no longer in ${b.file}`).toBe(true);
      }
    }
  });

  it("has the words that go inside alerts", () => {
    const kindWords = [...readFileSync(join(API, "requests/requests.service.ts"), "utf8").matchAll(/const kindWords[\s\S]*?;\n/g)][0]![0];
    const words = [
      ...Object.values(ATTENDANCE_LABEL).map((l) => l.toLowerCase()),
      ...Object.values(RELATION_LABEL).map((l) => l.toLowerCase()),
      ...Object.values(CERTIFICATE_LABEL).flatMap((l) => [l, l.toLowerCase()]),
      ...Object.values(CORRECTION_FIELD_LABEL).flatMap((l) => [l, l.toLowerCase()]),
      ...Object.values(REQUEST_KIND_INFO).map((k) => k.label),
      ...Object.values(PAYMENT_MODE_LABEL),
      ...(Object.keys(PAYMENT_MODE_LABEL) as (keyof typeof PAYMENT_MODE_LABEL)[]).map(paidBy),
      ...[...kindWords.matchAll(/"([a-z][a-z ]+)"/g)].map((m) => m[1]!),
      "Your child",
      "class",
    ];
    expect(words.filter((w) => WORDS[w] === undefined)).toEqual([]);
  });

  it("says the title of each kind of request and certificate", () => {
    for (const label of [...Object.values(REQUEST_KIND_INFO).map((k) => k.label), ...Object.values(CERTIFICATE_LABEL)])
      expect(SENTENCES[`${label}: {}`], label).toBeDefined();
    expect(sayAlert("Leave application: Aarav Gupta (6 A)", "hi")).toBe("छुट्टी का आवेदन: Aarav Gupta (6 A)");
    expect(sayAlert("Bonafide certificate: For the passport office", "hi")).toBe("बोनाफ़ाइड प्रमाणपत्र: For the passport office");
  });

  it("only lets a sentence of values alone be said when a value in it must be said in Hindi", () => {
    // "{}: {}" would otherwise match anyone's text
    const loose = Object.entries(SENTENCES).filter(([en, hi]) => en.includes("{}") && !hasLetters(en) && !/\{w\d\}/.test(hi));
    expect(loose).toEqual([]);
  });
});

describe("saying an alert in Hindi", () => {
  it("doesn't cut a sentence at a title's full stop", () => {
    expect(sayAlert('There is already an exam called "St. Xavier Prelims" this year. Ask the office.', "hi")).toBe(
      'इस साल "St. Xavier Prelims" नाम की परीक्षा पहले से है। Ask the office.',
    );
  });

  it("says dates, periods, money due and day counts", () => {
    expect(sayAlert("Aarav Gupta (6 A) was marked absent today, Wed, 16 Dec. If you didn't know, please call the school.", "hi")).toBe(
      "Aarav Gupta (6 A) आज, बुधवार, 16 दिसंबर, अनुपस्थित दर्ज हुए हैं। अगर आपको पता नहीं था, तो कृपया स्कूल को फ़ोन करें।",
    );
    expect(sayAlert("Aarav Gupta (6 A) is now marked late for today, Wed, 16 Dec. Please ignore the earlier absence message.", "hi")).toBe(
      "Aarav Gupta (6 A) की आज, बुधवार, 16 दिसंबर, की हाज़िरी अब देर से दर्ज है। कृपया पहले भेजे गए अनुपस्थिति संदेश पर ध्यान न दें।",
    );
    expect(
      sayAlert(
        "Aarav Gupta (6 A) was at school this morning but wasn't in periods 3 and 5 (Mathematics at 9:30 am, English at 11:10 am) today, Wed, 16 Dec. If you didn't know, please call the school.",
        "hi",
      ),
    ).toContain("लेकिन पीरियड 3 और 5 (Mathematics 9:30 am, English 11:10 am) में नहीं थे।");
    expect(
      sayAlert("₹12,700 for Aarav Gupta is overdue since 5 Sept. Pay in the app under Fees, or at the school office. Ignore this if you have just paid.", "hi"),
    ).toMatch(/^Aarav Gupta के लिए ₹12,700 5 सितंबर से बकाया है।/);
    expect(sayAlert("Waiting 3 days: leave application for Aarav Gupta (6 A)", "hi")).toBe("3 दिन से इंतज़ार: Aarav Gupta (6 A) का छुट्टी का आवेदन");
    expect(sayAlert("Meeting with Sunita Verma: Wed, 16 Dec, 10:30\u202fam", "hi")).toBe("Sunita Verma से मुलाकात: बुधवार, 16 दिसंबर, 10:30\u202fam");
  });

  it("says each sentence and part on its own, keeping someone's own words as written", () => {
    expect(sayAlert("Wed, 16 Dec to Fri, 18 Dec (3 school days). Get well soon.", "hi")).toBe(
      "बुधवार, 16 दिसंबर से शुक्रवार, 18 दिसंबर तक (3 स्कूल दिन)। Get well soon.",
    );
    expect(sayAlert("Mathematics homework: Exercise 4.2 (due Fri, 18 Dec) · Class teacher note: Bring a lunch box · and 2 more", "hi")).toBe(
      "Mathematics होमवर्क: Exercise 4.2 (शुक्रवार, 18 दिसंबर तक) · कक्षा शिक्षक का नोट: Bring a lunch box · 2 और",
    );
    expect(sayAlert("9:00 am to 1:00 pm, at the sports ground. Wear your house T-shirt.", "hi")).toBe(
      "9:00 am से 1:00 pm तक, जगह: the sports ground। Wear your house T-shirt.",
    );
    expect(sayAlert("Exercise 4.2. Due Fri, 18 Dec.", "hi")).toBe("Exercise 4.2। जमा करने की तारीख: शुक्रवार, 18 दिसंबर।");
    expect(sayAlert("Receipt R-0001 · UPI. Thank you. The receipt is in the app under Fees.", "hi")).toBe("रसीद R-0001 · UPI। धन्यवाद। रसीद ऐप में फ़ीस में है।");
  });

  it("leaves text that isn't ours alone", () => {
    for (const t of ["At the assembly, prizes will be given.", "Fees: last date 10 Jan", "Bring your book (page 4).", "Aarav: 18/20"])
      expect(sayAlert(t, "hi")).toBe(t);
    expect(sayAlert("Aarav is absent today", "en")).toBe("Aarav is absent today");
  });

  it("says a teacher's cover in Hindi: the day, registers, periods and times", () => {
    const cover = (title: string, body: string) => sayItem({ title, body, data: { coverDate: "2026-12-24" } }, "hi");
    expect(
      cover("Cover today: the 6 A register and 1 period", "For Teacher A: the 6 A register; period 2, 8:40 am to 9:20 am, 6 A Mathematics."),
    ).toMatchObject({
      title: "आज आपका कवर: 6 A का रजिस्टर और 1 पीरियड",
      body: "Teacher A की जगह: 6 A का रजिस्टर; पीरियड 2, 8:40 am से 9:20 am तक, 6 A Mathematics।",
    });
    // for two colleagues away: one sentence each
    expect(
      cover(
        "Cover on Mon, 28 Dec: 2 registers and 3 periods",
        "For Farah Siddiqui: period 7, 12:55 pm to 1:35 pm, 6 B Science. For Ravi Kumar: the 7 B register.",
      ),
    ).toMatchObject({
      title: "सोमवार, 28 दिसंबर को आपका कवर: 2 रजिस्टर और 3 पीरियड",
      body: "Farah Siddiqui की जगह: पीरियड 7, 12:55 pm से 1:35 pm तक, 6 B Science। Ravi Kumar की जगह: 7 B का रजिस्टर।",
    });
    expect(
      cover(
        "No cover tomorrow: 6 A Mathematics",
        "Teacher A is in after all. No longer yours: period 1, 8:00 am to 8:40 am, 6 A Mathematics; period 3, 9:30 am to 10:10 am, 6 B English.",
      ),
    ).toMatchObject({
      title: "कल अब आपका कवर नहीं: 6 A Mathematics",
      body: "Teacher A अब छुट्टी पर नहीं हैं। अब यह आपका नहीं: पीरियड 1, 8:00 am से 8:40 am तक, 6 A Mathematics; पीरियड 3, 9:30 am से 10:10 am तक, 6 B English।",
    });
    // short sentences are for the cover alert alone, and still only when what follows is ours
    expect(sayAlert("For Diwali: bring sweets. For Teacher A: the 6 A register.", "hi")).toBe("For Diwali: bring sweets. For Teacher A: the 6 A register.");
    expect(cover("Cover today: 6 A Art", "For Diwali: bring sweets.").body).toBe("For Diwali: bring sweets.");
  });

  it("shows a school notice as written, saying only its Urgent:", () => {
    const notice = { title: "Urgent: School closed tomorrow", body: "Due to rain. Aarav is absent today", data: { noticeId: "n1" } };
    expect(sayItem(notice, "hi")).toEqual({ ...notice, title: "ज़रूरी: School closed tomorrow" });
    expect(sayItem({ title: "Aarav is absent today", body: "x", data: { kind: "absence" } }, "hi").title).toBe("Aarav आज अनुपस्थित हैं");
  });
});

describe("alerts reach people in their app's language", () => {
  let app: INestApplication;
  let w: World;
  let token: string;
  const ids: string[] = [];
  beforeAll(async () => {
    app = await startApp();
    w = await world();
    token = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    const user = w.people.teacherA.id;
    const rows = await w.db.school(w.A.id, (tx) =>
      tx.notification.createManyAndReturn({
        data: [
          {
            schoolId: w.A.id,
            userId: user,
            category: "attendance",
            title: "Aarav is absent today",
            body: "Aarav Gupta (6 A) was marked absent today, Wed, 16 Dec. If you didn't know, please call the school.",
            data: { kind: "absence" },
          },
          { schoolId: w.A.id, userId: user, category: "notice", title: "Urgent: Annual Day", body: "Come at 9.", urgent: true, data: { noticeId: "n-1" } },
        ],
        select: { id: true },
      }),
    );
    ids.push(...rows.map((r) => r.id));
  });
  afterAll(async () => {
    await w?.db.school(w.A.id, (tx) => tx.notification.deleteMany({ where: { id: { in: ids } } }));
    await w?.cleanup();
    await app?.close();
  });

  it("lists the inbox in Hindi when the app asks, and in English otherwise", async () => {
    const hi = await client(app)
      .get("/api/v2/notifications?limit=10")
      .set({ authorization: `Bearer ${token}`, "accept-language": "hi" });
    expect(hi.status).toBe(200);
    const byId = new Map((hi.body.items as { id: string; title: string; body: string }[]).map((n) => [n.id, n]));
    expect(byId.get(ids[0]!)).toMatchObject({ title: "Aarav आज अनुपस्थित हैं", body: expect.stringMatching(/^Aarav Gupta \(6 A\) आज, बुधवार, 16 दिसंबर,/) });
    expect(byId.get(ids[1]!)).toMatchObject({ title: "ज़रूरी: Annual Day", body: "Come at 9." });
    const en = await client(app)
      .get("/api/v2/notifications?limit=10")
      .set({ authorization: `Bearer ${token}` });
    expect((en.body.items as { id: string; title: string }[]).find((n) => n.id === ids[0])!.title).toBe("Aarav is absent today");
  });

  it("lets a teacher choose about the parents' requests they are sent, not about their own child's fees", async () => {
    const prefs = await client(app)
      .get("/api/v2/notifications/prefs")
      .set({ authorization: `Bearer ${token}` });
    expect(prefs.body.categories.map((c: { key: string }) => c.key)).toEqual(["notice", "homework", "exams", "requests"]);
  });

  it("pushes to each phone in the language its app registered with", async () => {
    const hiPhone = `ExponentPushToken[hi-${w.tag}]`;
    const enPhone = `ExponentPushToken[en-${w.tag}]`;
    const auth = { authorization: `Bearer ${token}` };
    expect((await client(app).put("/api/v2/notifications/devices").set(auth).send({ token: hiPhone, platform: "android", locale: "hi" })).status).toBe(200);
    expect((await client(app).put("/api/v2/notifications/devices").set(auth).send({ token: enPhone, platform: "ios", locale: "en" })).status).toBe(200);
    await app.get(NotifyService).deliver({ schoolId: w.A.id, notificationIds: [ids[0]!], kind: "notice" });
    const push = app.get<ConsolePushSender>(PUSH_SENDER);
    expect(push.lastTo(hiPhone)).toMatchObject({ title: "Aarav आज अनुपस्थित हैं" });
    expect(push.lastTo(enPhone)).toMatchObject({ title: "Aarav is absent today" });
    // the inbox keeps the English it was written in; each reader gets their own language
    const row = await w.db.school(w.A.id, (tx) => tx.notification.findUniqueOrThrow({ where: { id: ids[0]! } }));
    expect(row.title).toBe("Aarav is absent today");
  });
});
