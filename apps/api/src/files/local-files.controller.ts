import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Controller, Get, HttpStatus, Inject, Param, Put, Req, Res } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../auth/decorators";
import type { Request, Response } from "express";
import { AppError, Errors } from "../common/errors";
import { PURPOSES } from "./purposes";
import { LocalFileStore } from "./local.store";
import { FILE_STORE, type FileStore } from "./store";

const TYPES: Record<string, string> = Object.fromEntries(
  Object.values(PURPOSES).flatMap((p) => Object.entries(p.types as Record<string, string>).map(([type, ext]) => [ext, type])),
);

/**
 * The local driver's stand-in for S3's presigned URLs: a signed token is the
 * permission, so these two routes need no sign-in. With the S3 driver they
 * answer 404.
 */
@Public()
@SkipThrottle()
@Controller("files/local")
export class LocalFilesController {
  constructor(@Inject(FILE_STORE) private readonly store: FileStore) {}

  private local() {
    if (!(this.store instanceof LocalFileStore)) throw Errors.notFound("File");
    return this.store;
  }

  @Put(":token")
  async upload(@Param("token") token: string, @Req() req: Request, @Res() res: Response) {
    const store = this.local();
    const g = store.verify(token);
    if (!g || g.m !== "put") throw new AppError("LINK_EXPIRED", "This upload link is not valid or has expired. Please try again.", HttpStatus.FORBIDDEN);
    const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== g.ct) throw Errors.validation(`This link is for a ${g.ct} file.`);
    const declared = Number(req.headers["content-length"] ?? -1);
    if (declared > (g.sz ?? 0)) throw new AppError("TOO_LARGE", "The file is larger than allowed.", HttpStatus.PAYLOAD_TOO_LARGE);

    const dest = store.pathFor(g.k);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.${process.pid}.${Date.now()}.part`;
    let bytes = 0;
    try {
      await pipeline(
        req,
        async function* (source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            bytes += chunk.length;
            if (bytes > (g.sz ?? 0)) throw new AppError("TOO_LARGE", "The file is larger than allowed.", HttpStatus.PAYLOAD_TOO_LARGE);
            yield chunk;
          }
        },
        createWriteStream(tmp, { flags: "wx" }),
      );
      if (bytes !== g.sz) throw Errors.validation("The upload was incomplete. Please try again.");
      await fs.rename(tmp, dest);
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
    res.status(HttpStatus.CREATED).json({ key: g.k, size: bytes });
  }

  @Get(":token")
  async download(@Param("token") token: string, @Res() res: Response) {
    const store = this.local();
    const g = store.verify(token);
    if (!g || g.m !== "get") throw new AppError("LINK_EXPIRED", "This link has expired. Open the file again from the app.", HttpStatus.FORBIDDEN);
    const file = store.pathFor(g.k);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat) throw Errors.notFound("File");
    res.setHeader("Content-Type", TYPES[path.extname(file).slice(1)] ?? "application/octet-stream");
    res.setHeader("Content-Length", String(stat.size));
    res.setHeader("Content-Disposition", g.d ?? "attachment");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    // the web apps run on other origins and show these (logos, photos) in <img>, like S3 links
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    await pipeline(createReadStream(file), res);
  }
}
