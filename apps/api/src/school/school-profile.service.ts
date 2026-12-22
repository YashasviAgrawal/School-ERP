import { Inject, Injectable } from "@nestjs/common";
import {
  readSchoolContact,
  type LogoConfirm,
  type LogoUpload,
  type ProfileField,
  type SchoolAddress,
  type SchoolProfile,
  type UpdateSchoolProfile,
  type UploadTicket,
} from "@erp/contracts";
import { Prisma } from "@erp/db";
import { type SchoolCtx, auditBy, isoDay } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { brandJson, logoUrl, readBrand } from "../platform/brand";

const clean = <T extends Record<string, unknown>>(o: T | null | undefined) => {
  if (!o) return null;
  const kept = Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string" && v.trim().length > 0));
  return Object.keys(kept).length ? (kept as T) : null;
};

/**
 * Settings > School profile: what the school keeps up to date itself. The
 * name, code, panel address, plan and time zone are the platform team's
 * (console), so they are shown here but not changed.
 */
@Injectable()
export class SchoolProfileService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FilesService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  profile(c: SchoolCtx): Promise<SchoolProfile> {
    return this.run(c, (tx) => this.read(tx, c.who.schoolId));
  }

  private async read(tx: Tx, schoolId: string): Promise<SchoolProfile> {
    const s = await tx.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: {
        name: true,
        code: true,
        slug: true,
        board: true,
        timezone: true,
        status: true,
        address: true,
        contact: true,
        brand: true,
        customDomain: true,
        plan: { select: { name: true } },
      },
    });
    const year = await tx.academicSession.findFirst({ where: { schoolId, status: "current" }, select: { id: true, name: true, startsOn: true, endsOn: true } });
    const brand = readBrand(s.brand);
    return {
      name: s.name,
      code: s.code,
      adminUrl: s.customDomain ? `https://${s.customDomain}` : env().ADMIN_URL_PATTERN.replace("{slug}", s.slug),
      board: s.board,
      timezone: s.timezone,
      status: s.status,
      plan: s.plan?.name ?? null,
      address: clean(s.address as SchoolAddress | null),
      contact: readSchoolContact(s.contact),
      color: brand.color ?? null,
      logoUrl: logoUrl(schoolId, brand),
      appName: brand.appName ?? null,
      currentYear: year ? { id: year.id, name: year.name, startsOn: isoDay(year.startsOn)!, endsOn: isoDay(year.endsOn)! } : null,
    };
  }

  /** Saves what was sent; the audit log names the fields that changed, with before and after. */
  update(c: SchoolCtx, input: UpdateSchoolProfile): Promise<SchoolProfile> {
    const id = c.who.schoolId;
    return this.run(c, async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id }, select: { name: true, board: true, address: true, contact: true, brand: true } });
      const brand = readBrand(s.brand);
      const was = { board: s.board, address: clean(s.address as SchoolAddress | null), contact: readSchoolContact(s.contact), color: brand.color ?? null };
      const next = {
        board: input.board === undefined ? was.board : input.board,
        address: input.address === undefined ? was.address : clean(input.address),
        contact: input.contact === undefined ? was.contact : clean(input.contact),
        color: input.color ?? was.color,
      };

      const changed: ProfileField[] = [];
      if (next.board !== was.board) changed.push("board");
      if (JSON.stringify(next.address) !== JSON.stringify(was.address)) changed.push("address");
      for (const k of ["phone", "email", "website"] as const) if ((next.contact?.[k] ?? null) !== (was.contact?.[k] ?? null)) changed.push(k);
      if (next.color !== was.color) changed.push("color");
      if (changed.length === 0) return this.read(tx, id);

      await tx.school.update({
        where: { id },
        data: {
          board: next.board,
          address: next.address ? (next.address as Prisma.InputJsonValue) : Prisma.DbNull,
          contact: next.contact ? (next.contact as Prisma.InputJsonValue) : Prisma.DbNull,
          brand: brandJson({ ...brand, color: next.color ?? undefined }),
        },
      });
      const pick = (o: typeof was) => ({
        board: o.board,
        address: o.address,
        phone: o.contact?.phone ?? null,
        email: o.contact?.email ?? null,
        website: o.contact?.website ?? null,
        color: o.color,
      });
      const before = pick(was);
      const after = pick(next);
      await auditBy(tx, c, {
        action: "school.profile",
        entity: "school",
        entityId: id,
        subject: s.name,
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: { ...Object.fromEntries(changed.map((k) => [k, after[k]])), fields: changed },
      });
      return this.read(tx, id);
    });
  }

  /* ------------------------------------------------------------ logo */

  /** A signed link to upload the logo straight to the file store. */
  logoUpload(c: SchoolCtx, input: LogoUpload): Promise<UploadTicket> {
    return this.files.createUpload(c.who.schoolId, { purpose: "school-logo", contentType: input.contentType, size: input.size, name: input.name });
  }

  /** After the upload: the new logo shows everywhere; the old file is kept as an earlier version. */
  setLogo(c: SchoolCtx, input: LogoConfirm): Promise<SchoolProfile> {
    const id = c.who.schoolId;
    return this.run(c, async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id }, select: { name: true, brand: true } });
      const brand = readBrand(s.brand);
      const previous = brand.logoKey ? await tx.file.findFirst({ where: { schoolId: id, key: brand.logoKey, deletedAt: null } }) : null;
      const file = await this.files.confirmUpload(tx, id, {
        purpose: "school-logo",
        key: input.key,
        contentType: input.contentType,
        size: input.size,
        name: input.name,
        uploadedBy: c.who.userId,
        replacesId: previous?.id ?? null,
      });
      if (previous) await tx.file.update({ where: { id: previous.id }, data: { deletedAt: new Date() } });
      await tx.school.update({ where: { id }, data: { brand: brandJson({ ...brand, logoKey: file.key, logoVersion: file.id.slice(-12) }) } });
      await auditBy(tx, c, {
        action: "school.logo",
        entity: "school",
        entityId: id,
        subject: s.name,
        before: { logo: Boolean(previous) },
        after: { logo: true, file: file.name ?? null },
      });
      return this.read(tx, id);
    });
  }

  removeLogo(c: SchoolCtx): Promise<SchoolProfile> {
    const id = c.who.schoolId;
    return this.run(c, async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id }, select: { name: true, brand: true } });
      const brand = readBrand(s.brand);
      if (!brand.logoKey) return this.read(tx, id);
      await tx.file.updateMany({ where: { schoolId: id, key: brand.logoKey, deletedAt: null }, data: { deletedAt: new Date() } });
      await tx.school.update({ where: { id }, data: { brand: brandJson({ ...brand, logoKey: undefined, logoVersion: undefined }) } });
      await auditBy(tx, c, { action: "school.logo", entity: "school", entityId: id, subject: s.name, before: { logo: true }, after: { logo: false } });
      return this.read(tx, id);
    });
  }
}
