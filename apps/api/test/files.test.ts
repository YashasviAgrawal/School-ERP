import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { S3Client } from "@aws-sdk/client-s3";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB, type Db } from "../src/db/db.module";
import { storageRoot } from "../src/files/files.module";
import { FilesService } from "../src/files/files.service";
import { keyBelongsTo, newKey, parseKey } from "../src/files/keys";
import { LocalFileStore } from "../src/files/local.store";
import { S3FileStore } from "../src/files/s3.store";
import { FILE_STORE, type FileStore } from "../src/files/store";
import { startApp } from "./app";
import { fixtures } from "./schools";

let app: INestApplication;
let db: Db;
let files: FilesService;
let store: FileStore;
let f: Awaited<ReturnType<typeof fixtures>>;
const http = () => request(app.getHttpServer());
const pathOf = (url: string) => new URL(url).pathname;
const PDF = Buffer.from("%PDF-1.7 test file");

beforeAll(async () => {
  app = await startApp();
  db = app.get(DB);
  files = app.get(FilesService);
  store = app.get(FILE_STORE);
  f = await fixtures();
});
afterAll(async () => {
  await f?.cleanup();
  await app?.close();
});

/** Upload through a ticket and record the file in that school. */
async function uploaded(schoolId: string, name = "fees.pdf") {
  const t = await files.createUpload(schoolId, { purpose: "notice-attachment", contentType: "application/pdf", size: PDF.length, name });
  await http().put(pathOf(t.url)).set("Content-Type", "application/pdf").send(PDF).expect(201);
  return db.school(schoolId, (tx) => files.confirmUpload(tx, schoolId, { key: t.key, purpose: "notice-attachment", contentType: "application/pdf", size: PDF.length, name }));
}

describe("file keys", () => {
  it("always sit under schools/<school_id>/<purpose>/", () => {
    const id = randomUUID();
    const key = newKey(id, "student-photo", "jpg");
    expect(parseKey(key)).toMatchObject({ schoolId: id, purpose: "student-photo" });
    expect(keyBelongsTo(key, id)).toBe(true);
    expect(keyBelongsTo(key, randomUUID())).toBe(false);
    expect(parseKey(`schools/${id}/x/../../etc/passwd`)).toBeNull();
    expect(() => newKey("not-a-school", "x", "pdf")).toThrow();
  });
});

describe("uploads and downloads (local driver)", () => {
  it("round-trips a file through signed links", async () => {
    const file = await uploaded(f.a);
    const url = await db.school(f.a, (tx) => files.downloadUrl(tx, f.a, file.id));
    const res = await http().get(pathOf(url)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toContain('filename="fees.pdf"');
    expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
  });

  it("a school can't get a link to another school's file (404) or record another school's key", async () => {
    const fileB = await uploaded(f.b);
    await expect(db.school(f.a, (tx) => files.downloadUrl(tx, f.a, fileB.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      db.school(f.a, (tx) => files.confirmUpload(tx, f.a, { key: fileB.key, purpose: "notice-attachment", contentType: "application/pdf", size: PDF.length })),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("checks the purpose, type and size before signing", async () => {
    await expect(files.createUpload(f.a, { purpose: "anything", contentType: "application/pdf", size: 10 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(files.createUpload(f.a, { purpose: "student-photo", contentType: "application/pdf", size: 10 })).rejects.toThrow(/JPG, PNG, WEBP/);
    await expect(files.createUpload(f.a, { purpose: "student-photo", contentType: "image/png", size: 50 * 1024 * 1024 })).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  it("refuses a forged, reused-for-download, expired or mismatched upload link", async () => {
    const t = await files.createUpload(f.a, { purpose: "report-card", contentType: "application/pdf", size: PDF.length });
    const path = pathOf(t.url);
    const forged = path.slice(0, -3) + (path.endsWith("AAA") ? "BBB" : "AAA");
    await http().put(forged).set("Content-Type", "application/pdf").send(PDF).expect(403);
    await http().get(path).expect(403);
    await http().put(path).set("Content-Type", "image/png").send(PDF).expect(422);
    await http().put(path).set("Content-Type", "application/pdf").send(Buffer.concat([PDF, PDF])).expect(413);
    const local = store as LocalFileStore;
    const token = path.split("/").pop()!;
    expect(local.verify(token, Date.now() + 11 * 60_000)).toBeNull();
  });
});

describe("S3 driver", () => {
  const s3 = new S3FileStore({
    bucket: "erp-files",
    region: "ap-south-1",
    client: new S3Client({ region: "ap-south-1", credentials: { accessKeyId: "AKIATESTTESTTEST", secretAccessKey: "test-secret" } }),
  });

  it("presigns an upload that fixes the type and size", async () => {
    const key = newKey(randomUUID(), "student-photo", "jpg");
    const t = await s3.signUpload(key, { contentType: "image/jpeg", size: 1234 });
    const u = new URL(t.url);
    expect(u.hostname).toContain("erp-files");
    expect(decodeURIComponent(u.pathname)).toBe(`/${key}`);
    expect(u.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("600");
  });

  it("presigns a short-lived download with the file's name", async () => {
    const url = new URL(await s3.signDownload(newKey(randomUUID(), "report-card", "pdf"), { fileName: "Report card.pdf" }));
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("response-content-disposition")).toContain('filename="Report card.pdf"');
  });
});

describe("local storage folder", () => {
  it("puts a relative folder inside apps/api, so the worker and the API share it whatever folder each runs in", () => {
    expect(storageRoot("storage")).toMatch(/[/\\]apps[/\\]api[/\\]storage$/);
    expect(storageRoot("/var/erp/files")).toBe("/var/erp/files");
  });
});
