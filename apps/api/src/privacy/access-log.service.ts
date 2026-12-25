import { Global, Inject, Injectable, Logger, Module } from "@nestjs/common";
import { ACCESS_COALESCE_MINUTES, type AccessLogPage, type AccessLogQuery, RECORD_AREAS, type RecordArea } from "@erp/contracts";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, dayDate } from "../common/school-ctx";
import { uuidv7 } from "../console/uuid";
import { DB, type Db, type Tx } from "../db/db.module";

type Query = Omit<AccessLogQuery, "limit"> & { limit: number };

/**
 * The log of staff opening a child's record (DPDP Act 2023: an access log for
 * children's data). Parents and students looking at their own family aren't
 * logged here, and neither is the platform team (their visits have their own
 * log). Opening the same thing again within a few minutes is one entry.
 */
@Injectable()
export class RecordAccessService {
  private readonly log = new Logger("RecordAccess");

  constructor(@Inject(DB) private readonly db: Db) {}

  /** Note that the signed-in member of staff opened this child's record. Never fails the request it belongs to. */
  async record(c: SchoolCtx, studentId: string, area: RecordArea, tx?: Tx) {
    if (c.who.audience !== "staff" || !UUID.test(studentId)) return;
    const write = (t: Tx) => t.$executeRaw`
      insert into record_access_log (id, school_id, student_id, user_id, actor_name, role_name, area, ip, request_id)
      select ${uuidv7()}::uuid, ${c.who.schoolId}::uuid, ${studentId}::uuid, u.id, u.name, ${c.who.roleName}, ${area}, ${c.ip}, ${c.requestId}
      from users u
      where u.id = ${c.who.userId}::uuid
        and exists (select 1 from students s where s.school_id = ${c.who.schoolId}::uuid and s.id = ${studentId}::uuid)
        and not exists (
          select 1 from record_access_log l
          where l.school_id = ${c.who.schoolId}::uuid and l.student_id = ${studentId}::uuid and l.user_id = u.id and l.area = ${area}
            and l.at > now() - make_interval(mins => ${ACCESS_COALESCE_MINUTES})
        )`;
    try {
      await (tx ? write(tx) : this.db.school(c.who.schoolId, write));
    } catch (e) {
      this.log.warn(`Could not log ${area} of student ${studentId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Who opened what, newest first: for one child, one member of staff, or the whole school. */
  async list(c: SchoolCtx, q: Query): Promise<AccessLogPage> {
    if (q.cursor && !UUID.test(q.cursor)) throw Errors.validation("That page link is out of date. Start again from the first page.");
    const schoolId = c.who.schoolId;
    const rows = await this.db.school(schoolId, (tx) =>
      tx.recordAccess.findMany({
        where: {
          schoolId,
          ...(q.studentId ? { studentId: q.studentId } : {}),
          ...(q.userId ? { userId: q.userId } : {}),
          ...(q.area ? { area: q.area } : {}),
          ...(q.from || q.to ? { at: { ...(q.from ? { gte: indiaDayStart(q.from) } : {}), ...(q.to ? { lt: indiaDayStart(q.to, 1) } : {}) } } : {}),
          ...(q.cursor ? { id: { lt: q.cursor } } : {}),
        },
        orderBy: { id: "desc" },
        take: q.limit + 1,
        include: { student: { select: { id: true, name: true, admissionNo: true } } },
      }),
    );
    const page = rows.slice(0, q.limit);
    return {
      items: page.map((r) => ({
        id: r.id,
        at: r.at.toISOString(),
        area: (r.area in RECORD_AREAS ? r.area : "profile") as RecordArea,
        userId: r.userId,
        actorName: r.actorName,
        roleName: r.roleName,
        student: r.student,
        ip: r.ip,
      })),
      nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
    };
  }
}

/** Midnight in India on that day (plus some days), as an instant. */
function indiaDayStart(day: string, plusDays = 0) {
  return new Date(dayDate(day)!.getTime() + plusDays * 86_400_000 - 330 * 60_000);
}

/** Global, so any feature's controller can log a child's record being opened. */
@Global()
@Module({ providers: [RecordAccessService], exports: [RecordAccessService] })
export class AccessLogModule {}
