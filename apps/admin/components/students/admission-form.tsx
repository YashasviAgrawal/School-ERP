"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CircleCheck, Plus, UserPlus } from "lucide-react";
import {
  AdmitStudent,
  BLOOD_GROUPS,
  CATEGORIES,
  GENDER_LABEL,
  todayIn,
  type Gender,
  type GuardianLookup,
  type SessionView,
  type StudentDetail,
  type Structure,
} from "@erp/contracts";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, PageHeader, Select, Textarea, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { apiFieldErrors, check, orUndef, type FieldErrors } from "@/lib/forms";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { GuardianRow, newGuardian, type GuardianDraft } from "./guardian-row";
import { SectionSelect, sectionOptions } from "./shared";

export function AdmissionPage() {
  return (
    <RequirePermission permission="students.manage">
      <Admission />
    </RequirePermission>
  );
}

type Draft = {
  sectionId: string;
  rollNo: string;
  admissionNo: string;
  name: string;
  gender: Gender | "";
  dateOfBirth: string;
  admissionDate: string;
  bloodGroup: string;
  category: string;
  religion: string;
  motherTongue: string;
  previousSchool: string;
  address: string;
};

const empty = (sectionId: string): Draft => ({
  sectionId,
  rollNo: "",
  admissionNo: "",
  name: "",
  gender: "",
  dateOfBirth: "",
  admissionDate: todayIn(),
  bloodGroup: "",
  category: "",
  religion: "",
  motherTongue: "",
  previousSchool: "",
  address: "",
});

function Admission() {
  const router = useRouter();
  const params = useSearchParams();
  // this year, or next year once it is set up (?year= picks it): a student joining in April is admitted ahead
  const years = useApi<SessionView[]>("/academics/sessions");
  const current = years.data?.find((y) => y.status === "current");
  const next = years.data
    ?.filter((y) => y.status === "upcoming" && current && y.startsOn > current.startsOn)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
  const [yearId, setYearId] = React.useState<string | null>(params.get("year"));
  const structure = useApi<Structure>("/academics/structure", yearId ? { sessionId: yearId } : undefined);
  const ahead = structure.data?.session.status === "upcoming";
  const sections = sectionOptions(structure.data);
  const [d, setD] = React.useState<Draft>(() => empty(params.get("sectionId") ?? ""));
  const [guardians, setGuardians] = React.useState<GuardianDraft[]>(() => [newGuardian("father", true), newGuardian("mother")]);
  const [attempted, setAttempted] = React.useState(false);
  const [serverErrors, setServerErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [sibling, setSibling] = React.useState<GuardianLookup | null>(null);
  const [admitted, setAdmitted] = React.useState<StudentDetail | null>(null);

  // an edit clears what the API last said; the form's own checks run again as it changes
  const edited = () => {
    setServerErrors({});
    setServerError(null);
  };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    edited();
    setD((x) => ({ ...x, [k]: v }));
  };
  const updateGuardians = (fn: (list: GuardianDraft[]) => GuardianDraft[]) => {
    edited();
    setGuardians(fn);
  };
  const section = sections.find((s) => s.id === d.sectionId);
  const full = section?.capacity != null && section.students >= section.capacity;

  // only the contacts with a number go; an empty second row is left out
  const filled = guardians.filter((g, i) => i === 0 || g.phone.trim() || g.name.trim());

  const primaryIdx = Math.max(
    0,
    filled.findIndex((g) => g.primary),
  );
  const body = {
    sectionId: d.sectionId,
    rollNo: d.rollNo && !ahead ? Number(d.rollNo) : undefined,
    admissionNo: orUndef(d.admissionNo),
    name: d.name,
    gender: d.gender || undefined,
    dateOfBirth: orUndef(d.dateOfBirth),
    admissionDate: orUndef(d.admissionDate),
    bloodGroup: d.bloodGroup || undefined,
    category: orUndef(d.category),
    religion: orUndef(d.religion),
    motherTongue: orUndef(d.motherTongue),
    previousSchool: orUndef(d.previousSchool),
    address: orUndef(d.address),
    guardians: filled.map((g, i) => ({ name: g.name, phone: g.phone, relation: g.relation, primary: i === primaryIdx })),
  };
  const checked = check(AdmitStudent, body);
  const errors = attempted && !checked.ok ? checked.errors : serverErrors;
  const error = attempted && !checked.ok ? "Some details need a look; they're marked above." : serverError;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (!checked.ok) return;
    setBusy(true);
    try {
      const s = await api.post<StudentDetail>("/students", body);
      setAdmitted(s);
      toast.success(`${s.name} admitted`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setServerErrors(apiFieldErrors(err) ?? {});
      setServerError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const again = () => {
    setD(empty(d.sectionId));
    setGuardians([newGuardian("father", true), newGuardian("mother")]);
    setAttempted(false);
    edited();
    setSibling(null);
    setAdmitted(null);
    structure.reload();
  };

  if (structure.error) return <ErrorState error={structure.error} onRetry={structure.reload} />;
  if (admitted) return <Admitted s={admitted} onAgain={again} />;

  return (
    <form onSubmit={submit} className="pb-24">
      <Link href="/students" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
      </Link>
      <PageHeader
        eyebrow="Students"
        title="Add a student"
        description={
          ahead
            ? `Into ${structure.data?.session.name ?? "next year"}, ahead of its start. They join their class when ${current?.name ?? "this year"} closes; parents can sign in to the app with the mobile numbers given here from today.`
            : `Into the ${structure.data?.session.name ?? ""} school year. Parents sign in to the app with the mobile numbers given here.`
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="block">
              <CardTitle>Class</CardTitle>
              <CardDescription className="mt-1">Numbers left blank are given automatically, the next in each series.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 pt-0 sm:grid-cols-3">
              {current && next && (
                <Field label="Joining in" className="sm:col-span-3">
                  <div className="inline-flex w-fit rounded-lg bg-muted p-1" role="radiogroup" aria-label="Joining in">
                    {[
                      { y: current, id: null, note: "this year" },
                      { y: next, id: next.id, note: "next year" },
                    ].map((o) => (
                      <button
                        key={o.y.id}
                        type="button"
                        role="radio"
                        aria-checked={(yearId ?? null) === o.id || (o.id === null && yearId === current.id)}
                        onClick={() => {
                          setYearId(o.id);
                          setD((x) => ({ ...x, sectionId: "", rollNo: "" }));
                          edited();
                        }}
                        className={cn(
                          "whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition",
                          (yearId ?? null) === o.id || (o.id === null && yearId === current.id)
                            ? "bg-card text-foreground shadow-soft"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {o.y.name} <span className="font-normal text-muted-foreground">{o.note}</span>
                      </button>
                    ))}
                  </div>
                </Field>
              )}
              <Field label="Class and section" required error={errors.sectionId} className="sm:col-span-3 lg:col-span-1">
                <SectionSelect
                  sections={sections}
                  value={d.sectionId}
                  onChange={(v) => set("sectionId", v)}
                  aria-invalid={Boolean(errors.sectionId)}
                  aria-label="Class and section"
                />
              </Field>
              {ahead ? (
                <Field label="Roll number" hint={`Given when ${current?.name ?? "this year"} closes, in name order`}>
                  <Input value="" disabled placeholder="At the year-end" aria-label="Roll number" />
                </Field>
              ) : (
                <Field label="Roll number" error={errors.rollNo} hint={section ? "Blank: the next in the section" : undefined}>
                  <Input
                    value={d.rollNo}
                    onChange={(e) => set("rollNo", e.target.value.replace(/\D/g, "").slice(0, 3))}
                    inputMode="numeric"
                    placeholder="Next"
                    aria-label="Roll number"
                  />
                </Field>
              )}
              <Field label="Admission number" error={errors.admissionNo} hint="Blank: the next number">
                <Input
                  value={d.admissionNo}
                  onChange={(e) => set("admissionNo", e.target.value.toUpperCase())}
                  placeholder="Next"
                  maxLength={30}
                  aria-label="Admission number"
                />
              </Field>
              {full && (
                <Note tone="warning" className="sm:col-span-3">
                  {section?.label} is full ({section?.capacity} students). Pick another section, or raise its limit in Classes.
                </Note>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="block">
              <CardTitle>The child</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 pt-0 sm:grid-cols-2">
              <Field label="Full name" required error={errors.name} className="sm:col-span-2">
                <Input
                  value={d.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="As on the birth certificate"
                  maxLength={80}
                  aria-label="Full name"
                  autoFocus
                />
              </Field>
              <Field label="Gender" error={errors.gender}>
                <div className="inline-flex rounded-lg bg-muted p-1" role="radiogroup" aria-label="Gender">
                  {(Object.keys(GENDER_LABEL) as Gender[]).map((gv) => (
                    <button
                      key={gv}
                      type="button"
                      role="radio"
                      aria-checked={d.gender === gv}
                      onClick={() => set("gender", d.gender === gv ? "" : gv)}
                      className={cn(
                        "rounded-md px-4 py-1.5 text-sm font-medium transition",
                        d.gender === gv ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {GENDER_LABEL[gv]}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Date of birth" error={errors.dateOfBirth}>
                <Input type="date" value={d.dateOfBirth} max={todayIn()} onChange={(e) => set("dateOfBirth", e.target.value)} aria-label="Date of birth" />
              </Field>
              <Field label="Blood group">
                <Select value={d.bloodGroup} onChange={(e) => set("bloodGroup", e.target.value)} aria-label="Blood group">
                  <option value="">Not known</option>
                  {BLOOD_GROUPS.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Admission date" error={errors.admissionDate}>
                <Input type="date" value={d.admissionDate} onChange={(e) => set("admissionDate", e.target.value)} aria-label="Admission date" />
              </Field>
              <Field label="Category">
                <Select value={d.category} onChange={(e) => set("category", e.target.value)} aria-label="Category">
                  <option value="">Not given</option>
                  {CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Religion">
                <Input value={d.religion} onChange={(e) => set("religion", e.target.value)} maxLength={30} aria-label="Religion" />
              </Field>
              <Field label="Mother tongue">
                <Input
                  value={d.motherTongue}
                  onChange={(e) => set("motherTongue", e.target.value)}
                  placeholder="e.g. Hindi"
                  maxLength={30}
                  aria-label="Mother tongue"
                />
              </Field>
              <Field label="Previous school">
                <Input value={d.previousSchool} onChange={(e) => set("previousSchool", e.target.value)} maxLength={120} aria-label="Previous school" />
              </Field>
              <Field label="Home address" className="sm:col-span-2">
                <Textarea
                  value={d.address}
                  onChange={(e) => set("address", e.target.value)}
                  rows={2}
                  maxLength={300}
                  className="min-h-0"
                  aria-label="Home address"
                />
              </Field>
              {sibling && !d.address && sibling.children.find((c) => c.address) && (
                <button
                  type="button"
                  className="-mt-2 text-left text-[13px] font-medium text-primary-ink hover:underline sm:col-span-2"
                  onClick={() => set("address", sibling.children.find((c) => c.address)?.address ?? "")}
                >
                  Use {sibling.children[0]?.name}&apos;s address
                </button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="block">
              <CardTitle>Parents and guardians</CardTitle>
              <CardDescription className="mt-1">
                Up to four. Each signs in to the app with their own mobile number, by SMS code; a parent with more than one child here sees all of them.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {guardians.map((g, i) => (
                <GuardianRow
                  key={g.key}
                  g={g}
                  index={i}
                  errors={errors}
                  onChange={(next) => updateGuardians((list) => list.map((x) => (x.key === g.key ? next : x)))}
                  onRemove={i > 0 ? () => updateGuardians((list) => list.filter((x) => x.key !== g.key)) : undefined}
                  onPrimary={() => updateGuardians((list) => list.map((x) => ({ ...x, primary: x.key === g.key })))}
                  onFound={setSibling}
                />
              ))}
              {errors.guardians && <Note tone="danger">{errors.guardians}</Note>}
              {guardians.length < 4 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => updateGuardians((list) => [...list, newGuardian(list.some((x) => x.relation === "mother") ? "guardian" : "mother")])}
                >
                  <Plus /> Add another contact
                </Button>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <Card className="p-5">
            <h3 className="text-sm font-semibold">What happens next</h3>
            <ol className="mt-3 space-y-3 text-[13px] text-muted-foreground">
              {[
                ahead
                  ? `The child gets an admission number now, and a roll number when ${current?.name ?? "this year"} closes.`
                  : "The child gets an admission number and a roll number in the section.",
                "Each parent's mobile number becomes their sign-in to the app; nothing to set up.",
                "Upload the birth certificate and other papers from the child's profile.",
              ].map((t, i) => (
                <li key={t} className="flex gap-2.5">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary-ink">
                    {i + 1}
                  </span>
                  {t}
                </li>
              ))}
            </ol>
          </Card>
          {section && (
            <Card className="p-5 text-sm">
              <div className="text-muted-foreground">Joining</div>
              <div className="mt-1 text-lg font-semibold">{section.label}</div>
              <div className="text-muted-foreground">
                {section.students} students{section.capacity ? ` of ${section.capacity}` : ""}
              </div>
            </Card>
          )}
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 backdrop-blur lg:pl-64">
        <div className="mx-auto flex max-w-7xl items-center justify-end gap-3 px-4 py-3 sm:px-8">
          {error && <span className="mr-auto hidden text-sm text-danger sm:block">{error}</span>}
          <Button type="button" variant="ghost" onClick={() => router.push("/students")}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={full}>
            <UserPlus /> Admit student
          </Button>
        </div>
      </div>
    </form>
  );
}

function Admitted({ s, onAgain }: { s: StudentDetail; onAgain: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card className="overflow-hidden text-center">
        <div className="bg-gradient-to-b from-success/10 to-transparent px-6 pb-2 pt-10">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success text-white shadow-soft">
            <CircleCheck className="size-7" />
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight">{s.name} is admitted</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {s.joining
              ? `Joins ${s.joining.classLabel} in ${s.joining.year}, with a roll number given at the year-end.`
              : `${s.classLabel ? `In ${s.classLabel}` : ""}${s.rollNo ? `, roll number ${s.rollNo}` : ""}.`}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-px border-y bg-border text-left">
          <div className="bg-card px-5 py-4">
            <div className="text-xs text-muted-foreground">Admission number</div>
            <div className="mt-0.5 font-semibold tabular-nums">{s.admissionNo}</div>
          </div>
          <div className="bg-card px-5 py-4">
            <div className="text-xs text-muted-foreground">Parents who can sign in</div>
            <div className="mt-0.5 font-semibold">{s.guardians.map((g) => g.name).join(", ")}</div>
          </div>
        </div>
        <p className="px-6 pt-4 text-[13px] text-muted-foreground">They sign in to the school&apos;s app with their mobile number and a code sent by SMS.</p>
        <div className="flex flex-col gap-2 p-6 sm:flex-row sm:justify-center">
          <Button variant="outline" onClick={onAgain}>
            <UserPlus /> Admit another
          </Button>
          <Button asChild>
            <Link href={`/students/${s.id}`}>Open the profile</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}
