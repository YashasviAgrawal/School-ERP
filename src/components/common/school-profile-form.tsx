"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { ColorPicker } from "@/components/common/color-picker";
import { BOARDS, INDIAN_STATES } from "@/lib/india";
import { updateSchoolProfileAction } from "@/server/core/platform/actions";
import { updateMySchoolProfileAction } from "@/server/core/platform/school-actions";

export type SchoolProfileValues = {
  name: string;
  shortName: string | null;
  board: string;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  timeZone: string;
  brandColor: string;
};

export function SchoolProfileForm({ initial, mode, schoolId, onSaved }: { initial: SchoolProfileValues; mode: "platform" | "admin"; schoolId?: string; onSaved?: () => void }) {
  const router = useRouter();
  const [v, setV] = React.useState(() => Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, x ?? ""])) as Record<keyof SchoolProfileValues, string>);
  const [pending, start] = React.useTransition();
  const [errors, setErrors] = React.useState<Record<string, string[] | undefined>>({});
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = mode === "platform" ? await updateSchoolProfileAction(schoolId!, v) : await updateMySchoolProfileAction(v);
      if (!res.ok) {
        setErrors((res.error.details as Record<string, string[]>) ?? {});
        toast.error(res.error.message);
        return;
      }
      setErrors({});
      toast.success("School profile saved");
      onSaved?.();
      router.refresh();
    });
  };
  const err = (k: string) => errors[k]?.[0];

  return (
    <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="School name" required error={err("name")} className="sm:col-span-2">
        <Input value={v.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="Short name">
        <Input value={v.shortName} onChange={(e) => set({ shortName: e.target.value })} />
      </Field>
      <Field label="Board">
        <Select value={v.board} onChange={(e) => set({ board: e.target.value })}>
          {[...new Set([v.board, ...BOARDS])].map((b) => (
            <option key={b}>{b}</option>
          ))}
        </Select>
      </Field>
      <Field label="Address" className="sm:col-span-2">
        <Input value={v.addressLine} onChange={(e) => set({ addressLine: e.target.value })} />
      </Field>
      <Field label="City">
        <Input value={v.city} onChange={(e) => set({ city: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="State">
          <Select value={v.state} onChange={(e) => set({ state: e.target.value })}>
            <option value="">Choose…</option>
            {INDIAN_STATES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="PIN code" error={err("pincode")}>
          <Input value={v.pincode} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, "") })} />
        </Field>
      </div>
      <Field label="Office phone">
        <Input value={v.phone} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} />
      </Field>
      <Field label="Office email" error={err("email")}>
        <Input value={v.email} type="email" onChange={(e) => set({ email: e.target.value })} />
      </Field>
      <Field label="Website" className="sm:col-span-2">
        <Input value={v.website} placeholder="www.school.edu.in" onChange={(e) => set({ website: e.target.value })} />
      </Field>
      <Field label="Brand colour" hint="Themes the admin panel and the parent app." className="sm:col-span-2">
        <ColorPicker value={v.brandColor} onChange={(brandColor) => set({ brandColor })} />
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={pending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
