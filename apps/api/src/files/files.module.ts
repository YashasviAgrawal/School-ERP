import path from "node:path";
import { Global, Module } from "@nestjs/common";
import { env } from "../config/env";
import { FilesService } from "./files.service";
import { LocalFilesController } from "./local-files.controller";
import { LocalFileStore } from "./local.store";
import { S3FileStore } from "./s3.store";
import { FILE_STORE, type FileStore } from "./store";

/** apps/api, from src/files or dist/files: the API and the worker (which runs the API's code from its own folder) share it. */
const API_ROOT = path.resolve(__dirname, "../..");

/** A relative STORAGE_DIR is inside apps/api, whichever process opens it, so files the worker makes are where the API serves them from. */
export function storageRoot(dir: string) {
  return path.isAbsolute(dir) ? dir : path.resolve(API_ROOT, dir);
}

export function makeFileStore(): FileStore {
  const e = env();
  if (e.STORAGE_DRIVER === "s3") return new S3FileStore({ bucket: e.S3_BUCKET!, region: e.S3_REGION, endpoint: e.S3_ENDPOINT });
  return new LocalFileStore(storageRoot(e.STORAGE_DIR), e.FILES_SIGNING_KEY, e.PUBLIC_API_URL);
}

@Global()
@Module({
  controllers: [LocalFilesController],
  providers: [{ provide: FILE_STORE, useFactory: makeFileStore }, FilesService],
  exports: [FILE_STORE, FilesService],
})
export class FilesModule {}
