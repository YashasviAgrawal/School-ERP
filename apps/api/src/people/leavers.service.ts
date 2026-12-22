import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import type { LeaverDays, LeaverSettings } from "@erp/contracts";
import { type SchoolCtx, auditBy, dayDate } from "../common/school-ctx";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { processor } from "../jobs/processors";
import { syncParentAccess } from "./guardians";
import { leaverRule } from "./leavers";

export const LEAVER_ACCESS_JOB = "leaver-access";

/**
 * Students > Parents > leavers: how long parents of a child who has left keep
 * read-only access, and the hourly sweep that closes a parent's sign-in at
 * the school once the window has passed for every child of theirs here.
 */
@Injectable()
export class LeaversService implements OnModuleInit {
  private readonly log = new Logger(LeaversService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
  ) {}

  onModuleInit() {
    processor("platform", LEAVER_ACCESS_JOB, () => this.sweep());
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  settings(c: SchoolCtx): Promise<LeaverSettings> {
    return this.run(c, async (tx) => {
      const rule = await leaverRule(tx, c.who.schoolId);
      const inWindow =
        rule.days > 0
          ? await tx.student.count({
              where: { schoolId: c.who.schoolId, status: { in: ["left", "tc_issued"] }, erasedAt: null, leftOn: { gte: dayDate(rule.cutoff)! } },
            })
          : 0;
      return { days: rule.days as LeaverDays, inWindow };
    });
  }

  /** A new window applies at once: parents of children who left gain or lose their read-only access now. */
  async update(c: SchoolCtx, days: LeaverDays): Promise<LeaverSettings> {
    await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const before = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { leaverDays: true } });
      if (before.leaverDays === days) return;
      await tx.school.update({ where: { id: schoolId }, data: { leaverDays: days } });
      const parents = await tx.studentGuardian.findMany({
        where: { schoolId, student: { status: { not: "active" } } },
        select: { userId: true },
        distinct: ["userId"],
      });
      for (const p of parents) await syncParentAccess(tx, schoolId, p.userId);
      await auditBy(tx, c, {
        action: "guardian.leavers",
        entity: "school",
        entityId: schoolId,
        subject: "Parents of students who left",
        before: { days: before.leaverDays },
        after: { days },
      });
    });
    return this.settings(c);
  }

  /** Parents still signed in whose children here have all left, with a window that has passed for at least one: check each. */
  async sweep(): Promise<{ schools: number; checked: number }> {
    const rows = await this.report.query<{ school_id: string; user_id: string }>(
      `select distinct m.school_id, m.user_id
         from memberships m
         join roles r on r.id = m.role_id and r.key = 'parent'
         join schools s on s.id = m.school_id
         join student_guardians g on g.school_id = m.school_id and g.user_id = m.user_id
         join students st on st.id = g.student_id
        where m.status = 'active' and st.status <> 'active'
          and (st.erased_at is not null
               or coalesce(st.left_on, date '1900-01-01') < (now() at time zone s.timezone)::date - s.leaver_access_days)
          and not exists (
                select 1 from student_guardians g2 join students st2 on st2.id = g2.student_id
                 where g2.school_id = m.school_id and g2.user_id = m.user_id and st2.status = 'active')`,
    );
    const bySchool = new Map<string, string[]>();
    for (const r of rows) bySchool.set(r.school_id, [...(bySchool.get(r.school_id) ?? []), r.user_id]);
    for (const [schoolId, users] of bySchool) {
      try {
        await this.db.school(schoolId, async (tx) => {
          for (const u of users) await syncParentAccess(tx, schoolId, u);
        });
      } catch (e) {
        this.log.error(`school ${schoolId}: leavers' access not checked: ${(e as Error).message}`);
      }
    }
    return { schools: bySchool.size, checked: rows.length };
  }
}
