import Link from "next/link";
import { notFound } from "next/navigation";
import { Cake, Droplet, GraduationCap, Hash, Home, MessageSquareWarning, UserRound } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { classTeacherOf, getStudentProfile } from "@/server/core/people/students";
import { maskMobile } from "@/server/core/identity/crypto";
import { Avatar } from "@/components/ui/misc";
import { ListRow, SectionTitle } from "@/components/mobile/bits";
import { prettyMobile } from "@/lib/utils";
import { loginStatus } from "@/server/core/identity/student-login";
import { StudentLoginCard } from "@/components/family/student-login-card";

export const metadata = { title: "Profile" };

export default async function ChildProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getFamilyContext();
  const child = ctx.children.find((c) => c.id === id);
  if (!child) notFound();
  const data = await withChild(id, async (tx) => {
    const p = await getStudentProfile(tx, child.schoolId, id);
    const teacher = child.sectionId ? await classTeacherOf(tx, child.schoolId, child.sectionId) : null;
    // a parent sets up the child's own login, when the school allows one for this child
    const login = !ctx.student && !child.readOnly ? await loginStatus(tx, child.schoolId, id) : null;
    return p ? { p, teacher, login } : null;
  });
  if (!data) notFound();
  const { student, guardians } = data.p;
  const siblings = ctx.children.filter((c) => c.id !== id && c.schoolId === child.schoolId);
  const t = ctx.t;

  return (
    <div>
      <div className="relative overflow-hidden rounded-3xl border bg-card p-6 text-center shadow-soft">
        <div className="brand-gradient absolute inset-x-0 top-0 h-20 opacity-90" />
        <div className="relative flex flex-col items-center">
          <Avatar name={student.name} src={student.photo} size={88} className="ring-4" />
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{student.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {child.classLabel ? t.common.classLabel(child.classLabel) : t.common.notInClass} · {child.school.name}
          </p>
        </div>
      </div>
      {child.readOnly && !child.pastYear && !child.studentLogin && (
        <p className="mt-3 rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
          {t.child.left(student.firstName)}
        </p>
      )}

      {data.teacher && (
        <>
          <SectionTitle>{t.child.classTeacher}</SectionTitle>
          <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-soft">
            <Avatar name={data.teacher.name} src={data.teacher.photo} size={44} />
            <div>
              <p className="font-medium">{data.teacher.name}</p>
              <p className="text-sm text-muted-foreground">{t.common.classLabel(child.classLabel ?? "")}</p>
            </div>
          </div>
        </>
      )}

      <SectionTitle>{t.child.details}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow icon={GraduationCap} title={child.classLabel ? t.child.section(child.className ?? "", child.classLabel.split("-").pop() ?? "") : t.common.notInClass} subtitle={data.p.current?.rollNumber != null ? t.child.roll(data.p.current.rollNumber) : t.child.classWord} />
        <ListRow icon={Cake} title={student.dateOfBirth ? t.date(student.dateOfBirth, "long") : t.common.notAdded} subtitle={t.child.dob} />
        <ListRow icon={Droplet} title={student.bloodGroup ?? t.common.notAdded} subtitle={t.child.blood} />
        <ListRow icon={Hash} title={student.admissionNo} subtitle={t.child.admission} />
        <ListRow icon={Home} title={[student.addressLine, student.city, student.pincode].filter(Boolean).join(", ") || t.common.notAdded} subtitle={t.child.address} />
      </div>

      {data.login && (data.login.available || data.login.on) && (
        <>
          <SectionTitle>{t.studentLogin.title}</SectionTitle>
          <StudentLoginCard
            studentId={id}
            name={student.firstName}
            showCode={ctx.isCommonApp}
            status={{
              on: data.login.on,
              admissionNo: data.login.admissionNo,
              schoolCode: data.login.schoolCode,
              setByName: data.login.setByName,
              setAt: data.login.setAt,
              lastSignInAt: data.login.lastSignInAt,
              setByMe: data.login.setByUserId === ctx.user.id,
            }}
          />
        </>
      )}

      <SectionTitle>{t.child.parents}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {guardians.map((g) => (
          <ListRow
            key={g.linkId}
            icon={UserRound}
            title={`${g.name}${g.userId === ctx.user.id ? t.child.you : ""}`}
            subtitle={`${t.relation[g.relation]}${g.mobile ? ` · ${g.userId === ctx.user.id ? prettyMobile(g.mobile) : maskMobile(g.mobile)}` : ""}`}
          />
        ))}
      </div>

      {siblings.length > 0 && (
        <>
          <SectionTitle>{t.child.siblings}</SectionTitle>
          <div className="rounded-2xl border bg-card px-3 shadow-soft">
            {siblings.map((s) => (
              <ListRow key={s.id} href={`/family/child/${s.id}`} icon={UserRound} title={s.name} subtitle={s.classLabel ? t.common.classLabel(s.classLabel) : t.common.notInClass} />
            ))}
          </div>
        </>
      )}

      {!ctx.student && (
        <Link href="/family/requests" className="mt-5 flex items-center gap-3 rounded-2xl border border-dashed bg-card/60 p-4 text-sm">
          <MessageSquareWarning className="size-5 shrink-0 text-primary" />
          <span>
            <span className="block font-medium">{t.child.wrong}</span>
            <span className="text-muted-foreground">{t.child.wrongHint(student.firstName)}</span>
          </span>
        </Link>
      )}
    </div>
  );
}
