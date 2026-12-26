"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, MessageCircle, MessageSquareText, Smartphone } from "lucide-react";
import {
  CHANNEL_RULES,
  CHANNEL_RULE_LABEL,
  NOTIFY_KINDS,
  type ChannelRule,
  type NotifyKind,
  type NotifySettings,
  type NotifySettingsView,
} from "@erp/contracts";
import { Button, Card, PageHeader, Progress, Skeleton, StatCard, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { pct } from "./shared";

export function NotifySettingsPage() {
  return (
    <RequirePermission permission={["settings.manage", "notices.send_school"]}>
      <Settings />
    </RequirePermission>
  );
}

const RULE_HINT: Record<ChannelRule, string> = {
  never: "App only",
  no_app: "Reaches families who haven't installed the app",
  always: "Everyone, app or not",
};

const CHANNELS = [
  { key: "sms", label: "SMS", Icon: MessageSquareText, hint: "A short text pointing to the notice in the app. Counts towards the plan's SMS each month." },
  { key: "whatsapp", label: "WhatsApp", Icon: MessageCircle, hint: "The school's WhatsApp template with the notice title." },
] as const;

function Settings() {
  const { can } = useSession();
  const editable = can("settings.manage");
  const { data, error, reload, setData } = useApi<NotifySettingsView>("/notices/settings");
  const [draft, setDraft] = React.useState<NotifySettings | null>(null);
  const [saving, setSaving] = React.useState(false);

  const back = (
    <Link href="/notices" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> Notices
    </Link>
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) {
    return (
      <div>
        {back}
        <Skeleton className="mb-6 h-12 w-80" />
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const value = draft ?? data.settings;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(data.settings);
  const set = (kind: NotifyKind, channel: "sms" | "whatsapp", rule: ChannelRule) => setDraft({ ...value, [kind]: { ...value[kind], [channel]: rule } });

  const save = async () => {
    setSaving(true);
    try {
      const after = await api.put<NotifySettingsView>("/notices/settings", value);
      setData(after);
      setDraft(null);
      toast.success("Channels saved. They apply to the next notice.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const withoutApp = data.people - data.withApp;

  return (
    <div className="pb-24">
      {back}
      <PageHeader
        eyebrow="Announcements"
        title="How families are told"
        description="Every message lands in the app first, with a push to the phone. Choose when the school also sends an SMS or a WhatsApp message."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <StatCard
          label="On the app"
          value={`${pct(data.withApp, data.people)}%`}
          icon={Smartphone}
          hint={`${data.withApp.toLocaleString("en-IN")} of ${data.people.toLocaleString("en-IN")} people have it on a phone`}
        >
          <Progress value={pct(data.withApp, data.people)} className="mt-3" />
        </StatCard>
        <StatCard
          label="SMS this month"
          value={data.smsThisMonth.toLocaleString("en-IN")}
          icon={MessageSquareText}
          tone={data.smsLimit !== null && data.smsThisMonth >= data.smsLimit ? "danger" : "info"}
          hint={
            data.smsLimit === null ? "No monthly limit on your plan" : `of ${data.smsLimit.toLocaleString("en-IN")} in the plan; texts stop when they run out`
          }
        >
          {data.smsLimit !== null && <Progress value={pct(data.smsThisMonth, data.smsLimit)} className="mt-3" />}
        </StatCard>
      </div>

      {!editable && (
        <Note tone="info" className="mb-6">
          Only someone who can change the school&apos;s settings can change these. You can see what applies.
        </Note>
      )}
      {withoutApp > 0 && (
        <Note tone="warning" className="mb-6" title={`${withoutApp.toLocaleString("en-IN")} ${withoutApp === 1 ? "person has" : "people have"} no app yet`}>
          {data.settings.notice.sms === "never" && data.settings.notice.whatsapp === "never"
            ? 'Everyday notices reach them only once they install the app. Set SMS to "Only people without the app" below so they still hear about them.'
            : "They hear about notices by text until they install the app; as more families do, the school sends fewer texts."}
        </Note>
      )}

      <div className="space-y-6">
        {(Object.keys(NOTIFY_KINDS) as NotifyKind[]).map((kind) => (
          <Card key={kind} className="overflow-hidden">
            <div className="border-b px-5 py-4 sm:px-6">
              <h2 className="font-semibold">{NOTIFY_KINDS[kind].label}</h2>
              <p className="text-sm text-muted-foreground">{NOTIFY_KINDS[kind].hint}</p>
            </div>
            <div className="divide-y">
              {CHANNELS.map((ch) => {
                const available = data.available[ch.key];
                const rule = value[kind][ch.key];
                return (
                  <div key={ch.key} className="flex flex-col gap-3 px-5 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-lg",
                          available ? "bg-primary-soft text-primary-soft-foreground" : "bg-muted text-muted-foreground",
                        )}
                      >
                        <ch.Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{ch.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {available ? ch.hint : "Not set up on this platform yet. Your provider can turn it on."}
                        </div>
                      </div>
                    </div>
                    <div
                      className={cn("grid shrink-0 grid-cols-3 gap-1 rounded-lg bg-muted p-1 lg:w-[460px]", (!available || !editable) && "opacity-60")}
                      role="radiogroup"
                      aria-label={`${NOTIFY_KINDS[kind].label} by ${ch.label}`}
                    >
                      {CHANNEL_RULES.map((r) => (
                        <button
                          key={r}
                          type="button"
                          role="radio"
                          aria-checked={rule === r}
                          disabled={!editable || (!available && r !== "never")}
                          onClick={() => set(kind, ch.key, r)}
                          title={RULE_HINT[r]}
                          className={cn(
                            "rounded-md px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed",
                            rule === r ? "bg-card text-foreground shadow-soft" : "text-muted-foreground enabled:hover:text-foreground",
                          )}
                        >
                          {CHANNEL_RULE_LABEL[r]}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        ))}
      </div>

      {editable && dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 backdrop-blur lg:pl-64">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-6 py-3">
            <span className="text-sm text-muted-foreground">You have changes that aren&apos;t saved.</span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setDraft(null)} disabled={saving}>
                Undo
              </Button>
              <Button onClick={save} loading={saving}>
                Save channels
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
