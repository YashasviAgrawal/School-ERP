import type { INestApplication } from "@nestjs/common";
import { PDFDocument } from "pdf-lib";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PapersService } from "../src/exams/papers.service";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let adminB: string;
const classes: Record<string, string> = {};
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const chapters: Record<string, string> = {};
let blueprint = "";
let firstPaper = "";

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname;
const render = (id: string) => app.get(PapersService).render(w.A.id, id);

type Q = { type: string; marks: number; difficulty: string; text: string; chapterId?: string | null; options?: string[]; answer?: string | null };
const maths = (q: Q) => ({ classId: classes["Class 6"], subjectId: subjects.Mathematics, chapterId: null, ...q });
const add = (who: string, q: object) => api.post("/api/v2/questions").set(auth(who)).send(q);

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) {
    classes[k.name] = k.id;
    for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  }
  for (const x of s.body.subjects) subjects[x.name] = x.id;
  // Teacher A teaches 6 A Mathematics only
  const t = await api
    .put(`/api/v2/academics/sections/${sections["6 A"]}/subjects/${subjects.Mathematics}/teacher`)
    .set(auth(admin))
    .send({ membershipId: w.m.teacherA.id });
  expect(t.status, JSON.stringify(t.body)).toBe(200);
  const syl = await api
    .put(`/api/v2/syllabus/classes/${classes["Class 6"]}/subjects/${subjects.Mathematics}`)
    .set(auth(admin))
    .send({
      chapters: ["Fractions", "Decimals", "Geometry"].map((title) => ({ title, weeks: 2, topics: [{ title: `${title} basics` }] })),
    });
  expect(syl.status, JSON.stringify(syl.body)).toBe(200);
  const got = await api.get(`/api/v2/syllabus/classes/${classes["Class 6"]}/subjects/${subjects.Mathematics}`).set(auth(admin));
  for (const ch of got.body.chapters) chapters[ch.title] = ch.id;
  const eng = await api
    .put(`/api/v2/syllabus/classes/${classes["Class 6"]}/subjects/${subjects.English}`)
    .set(auth(admin))
    .send({ chapters: [{ title: "Poems", weeks: 2, topics: [{ title: "A poem" }] }] });
  expect(eng.status).toBe(200);
  const e = await api.get(`/api/v2/syllabus/classes/${classes["Class 6"]}/subjects/${subjects.English}`).set(auth(admin));
  chapters.Poems = e.body.chapters[0].id;
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("the question bank", () => {
  it("takes questions from the subject's teachers, by chapter, with checks", async () => {
    const mcq = await add(
      teacher,
      maths({
        type: "mcq",
        marks: 1,
        difficulty: "easy",
        text: "Which is a proper fraction?",
        chapterId: chapters.Fractions,
        options: ["7/4", "3/8"],
        answer: "3/8",
      }),
    );
    expect(mcq.status, JSON.stringify(mcq.body)).toBe(201);
    expect(mcq.body).toMatchObject({ type: "mcq", chapter: { name: "Fractions" }, options: ["7/4", "3/8"], answer: "3/8", createdBy: "Teacher A", used: 0 });

    // not their subject, or another subject's chapter, or a broken question
    const english = await add(teacher, { ...maths({ type: "short", marks: 2, difficulty: "easy", text: "Write a poem." }), subjectId: subjects.English });
    expect(english.status).toBe(403);
    expect(english.body.error.message).toBe("You don't have permission to write questions and papers for Class 6 English: only its teachers do.");
    const wrongChapter = await add(admin, maths({ type: "short", marks: 2, difficulty: "easy", text: "What is a decimal?", chapterId: chapters.Poems }));
    expect(wrongChapter.body.error.message).toBe("Pick a chapter from this subject's syllabus.");
    const noAnswer = await add(admin, maths({ type: "mcq", marks: 1, difficulty: "easy", text: "Pick one of these.", options: ["1", "2"], answer: "3" }));
    expect(noAnswer.status).toBe(422);
    expect((await add(admin, maths({ type: "short", marks: 2, difficulty: "easy", text: "What is 1/2 + 1/2?" }))).status).toBe(201);
  });

  it("lists what the teacher may see, with counts by type and difficulty", async () => {
    await add(admin, {
      ...maths({ type: "short", marks: 2, difficulty: "easy", text: "Name a famous poem." }),
      subjectId: subjects.English,
      chapterId: chapters.Poems,
    });
    const mine = await api.get("/api/v2/questions").set(auth(teacher));
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expect(mine.body.total).toBe(2);
    expect(mine.body.items.every((q: { subject: { name: string } }) => q.subject.name === "Mathematics")).toBe(true);
    expect(mine.body.counts).toEqual({ byType: { mcq: 1, short: 1 }, byDifficulty: { easy: 2 } });
    const all = await api.get("/api/v2/questions").set(auth(admin));
    expect(all.body.total).toBe(3);
    const found = await api.get("/api/v2/questions").query({ q: "proper", classId: classes["Class 6"] }).set(auth(admin));
    expect(found.body.items.map((q: { text: string }) => q.text)).toEqual(["Which is a proper fraction?"]);
    // the subjects each person writes for, with what the bank holds
    const theirs = (await api.get("/api/v2/papers/subjects").set(auth(teacher))).body;
    expect(theirs.classes).toEqual([
      {
        id: classes["Class 6"],
        name: "Class 6",
        subjects: [
          {
            id: subjects.Mathematics,
            name: "Mathematics",
            questions: 2,
            blueprints: 0,
            papers: 0,
            chapters: ["Fractions", "Decimals", "Geometry"].map((name) => ({ id: chapters[name], name })),
          },
        ],
      },
    ]);
    const office = (await api.get("/api/v2/papers/subjects").set(auth(admin))).body;
    expect(
      office.classes.map((k: { name: string; subjects: { name: string; questions: number }[] }) => [k.name, k.subjects.map((x) => `${x.name} ${x.questions}`)]),
    ).toEqual([
      ["Class 6", ["English 1", "Mathematics 2"]],
      ["Class 7", ["English 0", "Mathematics 0"]],
    ]);
    const english = all.body.items.find((q: { subject: { name: string } }) => q.subject.name === "English");
    expect((await api.delete(`/api/v2/questions/${english.id}`).set(auth(teacher))).status).toBe(404);
    expect((await api.delete(`/api/v2/questions/${english.id}`).set(auth(admin))).status).toBe(200);
  });
});

describe("blueprints and papers", () => {
  const plan = () => ({
    classId: classes["Class 6"],
    subjectId: subjects.Mathematics,
    name: "Half-yearly pattern",
    minutes: 150,
    instructions: "Calculators are not allowed.",
    sections: [
      { title: "Section A", type: "mcq", count: 4, marks: 1 },
      { title: "Section B", type: "short", count: 3, marks: 2 },
    ],
    chapterIds: [chapters.Fractions, chapters.Decimals],
    mix: { easy: 50, medium: 25, hard: 25 },
  });

  it("say what the bank is short of, and a paper can't be made until it has enough", async () => {
    const created = await api.post("/api/v2/papers/blueprints").set(auth(teacher)).send(plan());
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    blueprint = created.body.id;
    expect(created.body).toMatchObject({ totalMarks: 10, questions: 7, ready: false, chapters: [{ name: "Fractions" }, { name: "Decimals" }] });
    expect(created.body.supply).toEqual([
      { title: "Section A", needed: 4, available: 1, short: 3 },
      // the chapterless short question isn't from the chosen chapters
      { title: "Section B", needed: 3, available: 0, short: 3 },
    ]);
    expect((await api.post("/api/v2/papers/blueprints").set(auth(teacher)).send(plan())).body.error.code).toBe("BLUEPRINT_EXISTS");
    const short = await api.post(`/api/v2/papers/blueprints/${blueprint}/generate`).set(auth(teacher)).send({});
    expect(short.status).toBe(422);
    expect(short.body.error.message).toBe(
      "Section A needs 4 multiple choice questions of 1 mark; the bank has 1 from the chosen chapters. Add 3 more, or ask for fewer. 1 other section is short too.",
    );

    // fill the bank: MCQs and short answers of each difficulty in both chapters, and a Geometry one that must not be drawn
    let n = 0;
    for (const chapter of ["Fractions", "Decimals"])
      for (const difficulty of ["easy", "medium", "hard"]) {
        n++;
        await add(
          teacher,
          maths({
            type: "mcq",
            marks: 1,
            difficulty,
            text: `${chapter} ${difficulty} choice ${n}`,
            chapterId: chapters[chapter],
            options: ["A", "B"],
            answer: "B",
          }),
        );
        await add(
          teacher,
          maths({ type: "short", marks: 2, difficulty, text: `${chapter} ${difficulty} short ${n}`, chapterId: chapters[chapter], answer: `Answer ${n}` }),
        );
      }
    await add(teacher, maths({ type: "short", marks: 2, difficulty: "easy", text: "Geometry short", chapterId: chapters.Geometry }));
    const view = (await api.get(`/api/v2/papers/blueprints/${blueprint}`).set(auth(teacher))).body;
    expect(view.ready).toBe(true);
    expect(view.supply.map((r: { short: number }) => r.short)).toEqual([0, 0]);
  });

  it("make a paper and its answer key from the bank, the same seed making the same paper", async () => {
    const made = await api.post(`/api/v2/papers/blueprints/${blueprint}/generate`).set(auth(teacher)).send({ title: "Half-yearly examination", seed: 4821 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    firstPaper = made.body.id;
    expect(made.body).toMatchObject({
      title: "Half-yearly examination",
      seed: 4821,
      status: "queued",
      totalMarks: 10,
      questions: 7,
      minutes: 150,
      createdBy: "Teacher A",
    });
    // 4 × (50/25/25) = 2/1/1, and 3 × = 1.5/0.75/0.75, rounded to 1/1/1 so the counts add up
    expect(made.body.mix).toEqual({ easy: 3, medium: 2, hard: 2 });
    const texts = made.body.sections.flatMap((s: { questions: { text: string }[] }) => s.questions.map((q) => q.text));
    expect(texts.some((t: string) => t.startsWith("Geometry"))).toBe(false);
    expect(made.body.sections[0].questions.map((q: { difficulty: string }) => q.difficulty)).toEqual(["easy", "easy", "medium", "hard"]);
    expect(new Set(texts).size).toBe(7);
    const early = await api.get(`/api/v2/papers/${firstPaper}/files`).set(auth(teacher));
    expect(early.body.error.code).toBe("PAPER_NOT_READY");

    await render(firstPaper);
    const links = await api.get(`/api/v2/papers/${firstPaper}/files`).set(auth(teacher));
    expect(links.status, JSON.stringify(links.body)).toBe(200);
    for (const [which, title] of [
      ["paper", "Half-yearly examination - Class 6 Mathematics"],
      ["key", "Half-yearly examination - Class 6 Mathematics - answer key"],
    ] as const) {
      const file = await request(app.getHttpServer()).get(pathOf(links.body[which].url)).buffer(true);
      expect(file.status).toBe(200);
      expect(file.headers["content-type"]).toBe("application/pdf");
      const doc = await PDFDocument.load(file.body as Buffer);
      expect(doc.getTitle()).toBe(title);
    }

    const again = await api.post(`/api/v2/papers/blueprints/${blueprint}/generate`).set(auth(teacher)).send({ seed: 4821 });
    const ids = (b: { sections: { questions: { id: string }[] }[] }) => b.sections.flatMap((s) => s.questions.map((q) => q.id));
    expect(ids(again.body)).toEqual(ids(made.body));
    expect(again.body.title).toBe("Half-yearly pattern");
    // a new paper without a seed prefers questions the last papers didn't use
    const fresh = await api.post(`/api/v2/papers/blueprints/${blueprint}/generate`).set(auth(teacher)).send({});
    expect(fresh.body.seed).toEqual(expect.any(Number));
    expect(ids(fresh.body).filter((x) => ids(made.body).includes(x)).length).toBeLessThan(7);

    const view = (await api.get(`/api/v2/papers/blueprints/${blueprint}`).set(auth(teacher))).body;
    expect(view.recent.map((p: { status: string }) => p.status)).toEqual(["queued", "queued", "ready"]);
    expect(view.papers).toBe(3);
  });

  it("keeps a paper's questions as they were drawn when the bank changes", async () => {
    const paper = (await api.get(`/api/v2/papers/${firstPaper}`).set(auth(teacher))).body;
    const q = paper.sections[1].questions[0];
    const bank = (await api.get("/api/v2/questions").query({ q: q.text }).set(auth(teacher))).body.items[0];
    // the paper and its same-seed twin (the third, unseeded paper may have drawn it too)
    expect(bank.used).toBeGreaterThanOrEqual(2);
    const edited = await api
      .patch(`/api/v2/questions/${q.id}`)
      .set(auth(teacher))
      .send(maths({ type: "short", marks: 2, difficulty: q.difficulty, text: "Rewritten question", chapterId: bank.chapter.id, answer: "New" }));
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect((await api.delete(`/api/v2/questions/${q.id}`).set(auth(teacher))).status).toBe(200);
    const after = (await api.get(`/api/v2/papers/${firstPaper}`).set(auth(teacher))).body;
    expect(after.sections[1].questions[0]).toMatchObject({ id: q.id, text: q.text });
  });

  it("are the subject's teachers' and the exam office's only", async () => {
    // Teacher A loses 6 A Mathematics: the blueprint and its papers are out of reach
    await w.db.school(w.A.id, (tx) => tx.teacherAssignment.deleteMany({ where: { schoolId: w.A.id, membershipId: w.m.teacherA.id } }));
    expect((await api.get(`/api/v2/papers/blueprints/${blueprint}`).set(auth(teacher))).status).toBe(404);
    expect((await api.get(`/api/v2/papers/${firstPaper}`).set(auth(teacher))).status).toBe(404);
    expect((await api.get("/api/v2/papers/blueprints").set(auth(teacher))).body).toEqual([]);
    expect((await api.get("/api/v2/questions").set(auth(teacher))).body.total).toBe(0);
    const list = await api.get("/api/v2/papers/blueprints").query({ classId: classes["Class 6"] }).set(auth(admin));
    expect(list.body.map((b: { name: string; papers: number }) => [b.name, b.papers])).toEqual([["Half-yearly pattern", 3]]);
  });

  it("go with their papers and the PDFs when removed", async () => {
    const files = await w.db.school(w.A.id, (tx) =>
      tx.generatedPaper.findFirstOrThrow({ where: { id: firstPaper }, select: { paperFileId: true, keyFileId: true } }),
    );
    expect((await api.delete(`/api/v2/papers/blueprints/${blueprint}`).set(auth(admin))).status).toBe(200);
    expect((await api.get(`/api/v2/papers/${firstPaper}`).set(auth(admin))).status).toBe(404);
    const left = await w.db.school(w.A.id, (tx) => tx.file.count({ where: { id: { in: [files.paperFileId!, files.keyFileId!] }, deletedAt: null } }));
    expect(left).toBe(0);
  });

  it("is an add-on: a school without it gets none of it", async () => {
    for (const path of ["/api/v2/questions", "/api/v2/papers/blueprints"])
      expect((await api.get(path).set(auth(adminB))).body.error?.code, path).toBe("MODULE_DISABLED");
  });
});
