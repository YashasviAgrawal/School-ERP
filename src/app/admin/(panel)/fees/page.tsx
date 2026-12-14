import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarRange, CheckCircle2, Circle, CreditCard, Grid3x3, HandCoins, IndianRupee, ReceiptText, Wallet } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { overview } from "@/server/modules/fees/view";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Avatar, Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { inr, Money, MODE_LABEL } from "@/components/fees/bits";
import { fmtDate, fmtMonth, todayISO } from "@/lib/dates";
import { cn, percent } from "@/lib/utils";

export const metadata = { title: "Fees" };

export default async function FeesOverview() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return <NoAccess what="fees" />;
  if (!ctx.session) return <EmptyState icon={Wallet} title="No session yet" description="Create the academic session first, then set up its fees." />;
  const today = todayISO(ctx.school.timeZone);
  const data = await withAdmin((tx) => overview(tx, ctx.school.id, ctx.session!.id, today));
  const canCollect = ctx.perms.has("fees.collect");
  const canManage = ctx.perms.has("fees.manage");
  const collected = percent(data.totals.paid, data.totals.payable);
  const steps = [
    { done: data.structures.any > 0, label: "Build each class's fee structure", href: "/admin/fees/structures" },
    { done: data.structures.published > 0, label: "Publish it, so parents see their dues", href: "/admin/fees/structures" },
    { done: data.online, label: "Turn on online payment (optional)", href: "/admin/fees/setup#online" },
  ];
  const setupLeft = canManage && steps.some((s) => !s.done);

  return (
    <div>
      <PageHeader
        eyebrow="Fees"
        title="Fee overview"
        description={`${ctx.session.name} · what has come in, what is still due, and how each class is doing.`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/fees/dues?view=overdue">
                <AlertTriangle /> Overdue list
              </Link>
            </Button>
            {canCollect && (
              <Button asChild>
                <Link href="/admin/fees/collect">
                  <HandCoins /> Collect fee
                </Link>
              </Button>
            )}
          </>
        }
      />

      {setupLeft && (
        <Card className="mb-6 overflow-hidden">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Grid3x3 className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Finish setting up fees</p>
              <ol className="mt-2 grid gap-1.5 text-sm sm:grid-cols-3">
                {steps.map((s) => (
                  <li key={s.label}>
                    <Link href={s.href} className={cn("flex items-center gap-2 hover:text-primary", s.done && "text-muted-foreground line-through decoration-muted-foreground/40")}>
                      {s.done ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <Circle className="size-4 shrink-0 text-muted-foreground" />}
                      {s.label}
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </Card>
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Collected today" value={inr(data.today.total)} icon={IndianRupee} tone="success" hint={`${data.today.count} receipt${data.today.count === 1 ? "" : "s"}`} />
        <StatCard label={`Collected in ${fmtMonth(today.slice(0, 7))}`} value={inr(data.month.total)} icon={CalendarRange} tone="primary" hint={`${data.month.count} receipt${data.month.count === 1 ? "" : "s"}`} />
        <StatCard label="Still due this session" value={inr(data.totals.due)} icon={Wallet} tone="info" hint={`${collected}% of ${inr(data.totals.payable)} collected`}>
          <Progress value={collected} className="mt-3 h-1.5" />
        </StatCard>
        <StatCard label="Overdue" value={inr(data.totals.overdue)} icon={AlertTriangle} tone={data.totals.overdue ? "danger" : "success"} hint={data.totals.overdueStudents ? `${data.totals.overdueStudents} student${data.totals.overdueStudents === 1 ? "" : "s"} past a due date` : "Nobody is behind"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <div>
              <h2 className="font-semibold">By class</h2>
              <p className="text-xs text-muted-foreground">Published structures only</p>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/fees/dues">
                All dues <ArrowRight />
              </Link>
            </Button>
          </div>
          {data.classes.length ? (
            <Table>
              <THead>
                <TR>
                  <TH>Class</TH>
                  <TH className="text-right">Students</TH>
                  <TH className="w-[32%]">Collected</TH>
                  <TH className="text-right">Due</TH>
                  <TH className="text-right">Overdue</TH>
                </TR>
              </THead>
              <TBody>
                {data.classes.map((c) => {
                  const p = percent(c.paid, c.payable);
                  return (
                    <TR key={c.classId}>
                      <TD className="font-medium">
                        <Link href={`/admin/fees/dues?class=${c.classId}`} className="hover:text-primary">
                          {c.className}
                        </Link>
                      </TD>
                      <TD className="text-right tabular-nums">{c.students}</TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          <Progress value={p} className="h-1.5 flex-1" />
                          <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{p}%</span>
                        </div>
                      </TD>
                      <TD className="text-right">
                        <Money value={c.due} muted />
                      </TD>
                      <TD className={cn("text-right", c.overdue > 0 && "font-medium text-danger")}>
                        <Money value={c.overdue} muted />
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          ) : (
            <EmptyState compact icon={Grid3x3} title="No published fees yet" description="Once a class's structure is published, its dues show here." action={canManage ? <Button asChild size="sm"><Link href="/admin/fees/structures">Set up structures</Link></Button> : undefined} />
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <h2 className="font-semibold">Latest receipts</h2>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/fees/receipts">
                All receipts <ArrowRight />
              </Link>
            </Button>
          </div>
          {data.recent.length ? (
            <ul className="divide-y">
              {data.recent.map((r) => (
                <li key={r.id}>
                  <Link href={`/admin/fees/students/${r.studentId}?session=${r.sessionId}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-muted/40">
                    <Avatar name={r.student.name} src={r.student.photoUrl} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-sm font-medium", r.status === "cancelled" && "text-muted-foreground line-through")}>{r.student.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {r.receiptNo} · {r.source === "online" ? <span className="inline-flex items-center gap-1"><CreditCard className="inline size-3" /> Online</span> : MODE_LABEL[r.mode]} · {fmtDate(r.paidOn, "dayMonth")}
                      </p>
                    </div>
                    {r.status === "cancelled" ? <Badge tone="danger">Cancelled</Badge> : <Money value={r.amount} className="text-sm font-semibold" />}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={ReceiptText} title="No receipts yet" description="Fees collected at the counter or paid online by parents show here." />
          )}
        </Card>
      </div>
    </div>
  );
}
