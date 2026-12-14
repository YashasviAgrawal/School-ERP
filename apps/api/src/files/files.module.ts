import path from "node:path";
import { Global, Module } from "@nestjs/common";
import { env } from "../config/env";
import { FilesService } from "./files.service";
import { LocalFilesController } from "./local-files.controller";
import { LocalFileStore } from "./local.store";
import { S3FileStore } from "./s3.store";
import { FILE_STORE, type FileStore } from "./store";

export function makeFileStore(): FileStore {
  const e = env();
  if (e.STORAGE_DRIVER === "s3") return new S3FileStore({ bucket: e.S3_BUCKET!, region: e.S3_REGION, endpoint: e.S3_ENDPOINT });
  return new LocalFileStore(path.resolve(e.STORAGE_DIR), e.FILES_SIGNING_KEY, e.PUBLIC_API_URL);
}

@Global()
@Module({
  controllers: [LocalFilesController],
  providers: [{ provide: FILE_STORE, useFactory: makeFileStore }, FilesService],
  exports: [FILE_STORE, FilesService],
})
export class FilesModule {}
