"use client";
import * as React from "react";
import type { Gender, StaffDetail, StaffListItem } from "@erp/contracts";
import { Avatar, Badge, Field, Input, Select, Textarea, cn } from "@erp/ui";
import { orNull, type FieldErrors } from "@/lib/forms";

/** Staff are adults: the student form's Boy and Girl read wrong here. */
export const STAFF_GENDER: Record<Gender, string> = { male: "Male", female: "Female", other: "Other" };

/** Common Indian school designations, offered while typing (any other can be typed). */
const DESIGNATIONS = [
  "Principal",
  "Vice principal",
  "Headmistress",
  "Coordinator",
  "PGT",
  "TGT",
  "PRT",
  "NTT",
  "Sports teacher",
  "Music teacher",
  "Art teacher",
  "Librarian",
  "Lab assistant",
  "Counsellor",
  "Accountant",
  "Office assistant",
  "Receptionist",
];
const DEPARTMENTS = [
  "Pre-primary",
  "Primary",
  "Science",
  "Mathematics",
  "Languages",
  "Social science",
  "Computer science",
  "Sports",
  "Arts",
  "Office",
  "Accounts",
];

export type ProfileDraft = {
  employeeNo: string;
  designation: string;
  department: string;
  joinedOn: string;
  gender: "" | Gender;
  dateOfBirth: string;
  qualification: string;
  address: string;
};

export const emptyProfile = (): ProfileDraft => ({
  employeeNo: "",
  designation: "",
  department: "",
  joinedOn: "",
  gender: "",
  dateOfBirth: "",
  qualification: "",
  address: "",
});

export const profileFrom = (s: StaffDetail): ProfileDraft => ({
  employeeNo: s.employeeNo ?? "",
  designation: s.designation ?? "",
  department: s.department ?? "",
  joinedOn: s.joinedOn ?? "",
  gender: s.gender ?? "",
  dateOfBirth: s.dateOfBirth ?? "",
  qualification: s.qualification ?? "",
  address: s.address ?? "",
});

/** The profile as the API takes it: a cleared field is sent as null, so it is cleared there too. */
export const profileBody = (d: ProfileDraft) => ({
  employeeNo: orNull(d.employeeNo),
  designation: orNull(d.designation),
  department: orNull(d.department),
  joinedOn: d.joinedOn || null,
  gender: d.gender || null,
  dateOfBirth: d.dateOfBirth || null,
  qualification: orNull(d.qualification),
  address: orNull(d.address),
});

const today = () => new Date().toISOString().slice(0, 10);

/** The work fields: employee number, designation, department and joining date. */
export function WorkFields({ d, set, errors }: { d: ProfileDraft; set: (k: keyof ProfileDraft, v: string) => void; errors: FieldErrors }) {
  const id = React.useId();
  return (
    <>
      <Field label="Designation" error={errors.designation} hint="PGT, TGT, Accountant…">
        <Input value={d.designation} onChange={(e) => set("designation", e.target.value)} list={`${id}-designations`} maxLength={60} aria-label="Designation" />
      </Field>
      <datalist id={`${id}-designations`}>
        {DESIGNATIONS.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <Field label="Department" error={errors.department}>
        <Input value={d.department} onChange={(e) => set("department", e.target.value)} list={`${id}-departments`} maxLength={60} aria-label="Department" />
      </Field>
      <datalist id={`${id}-departments`}>
        {DEPARTMENTS.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <Field label="Employee number" error={errors.employeeNo}>
        <Input
          value={d.employeeNo}
          onChange={(e) => set("employeeNo", e.target.value.toUpperCase())}
          maxLength={30}
          placeholder="e.g. EMP-014"
          aria-label="Employee number"
        />
      </Field>
      <Field label="Joined on" error={errors.joinedOn}>
        <Input type="date" value={d.joinedOn} max={today()} onChange={(e) => set("joinedOn", e.target.value)} aria-label="Joined on" />
      </Field>
    </>
  );
}

/** The personal fields: gender, date of birth, qualification and address. */
export function PersonalFields({ d, set, errors }: { d: ProfileDraft; set: (k: keyof ProfileDraft, v: string) => void; errors: FieldErrors }) {
  return (
    <>
      <Field label="Gender">
        <Select value={d.gender} onChange={(e) => set("gender", e.target.value)} aria-label="Gender">
          <option value="">Not given</option>
          {(Object.keys(STAFF_GENDER) as Gender[]).map((g) => (
            <option key={g} value={g}>
              {STAFF_GENDER[g]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Date of birth" error={errors.dateOfBirth}>
        <Input type="date" value={d.dateOfBirth} max={today()} onChange={(e) => set("dateOfBirth", e.target.value)} aria-label="Date of birth" />
      </Field>
      <Field label="Qualification" error={errors.qualification} className="sm:col-span-2" hint="e.g. M.Sc. Physics, B.Ed.">
        <Input value={d.qualification} onChange={(e) => set("qualification", e.target.value)} maxLength={120} aria-label="Qualification" />
      </Field>
      <Field label="Address" error={errors.address} className="sm:col-span-2">
        <Textarea value={d.address} onChange={(e) => set("address", e.target.value)} maxLength={300} rows={2} aria-label="Address" />
      </Field>
    </>
  );
}

/** A role's colour dot and name. */
export function RoleTag({ role, className }: { role: StaffListItem["role"]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: role.color }} aria-hidden />
      {role.name}
    </span>
  );
}

/** Photo, name and what they do, for a list row. */
export function StaffName({ s, sub }: { s: StaffListItem; sub?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={s.name} src={s.photoUrl} size={36} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{s.name}</span>
          {s.status === "suspended" && <Badge tone="warning">Suspended</Badge>}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {sub ?? ([s.designation, s.employeeNo].filter(Boolean).join(" · ") || "No designation yet")}
        </div>
      </div>
    </div>
  );
}
