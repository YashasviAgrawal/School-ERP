import Ionicons from "@expo/vector-icons/Ionicons";
import { type DueInstalment, type FileLink, type MyFees, type MyReceipt, type OrderView, rupees } from "@erp/contracts";
import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, Empty, SectionLabel, TextButton } from "../src/components/kit";
import { HelpButton } from "../src/components/tour";
import { BackButton, Button, Note } from "../src/components/ui";
import { OfflineBar } from "../src/components/offline-bar";
import { LeftNote, PastYearNote, YearPicker } from "../src/components/year-picker";
import { type Key, useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { useFamilyYear } from "../src/lib/children";
import { defaultPick, owedOn, paidWithFines, pickTotal, togglePick, unpaid } from "../src/lib/fees";
import { firstName, shortDay, timeLabel } from "../src/lib/format";
import { openFetched } from "../src/lib/open-file";
import { useSession } from "../src/lib/session";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

/** How often a started payment is checked while its page is open. */
const POLL_MS = 3000;

/**
 * A child's fees: what is owed now, paying it online, every instalment of
 * the year and the receipts. A parent pays on the school's payment page in
 * the browser; the screen keeps checking until the payment is in.
 */
export default function FeesScreen() {
  const params = useLocalSearchParams<{ studentId?: string; order?: string }>();
  const t = useT();
  const { c } = useTheme();
  const { me } = useSession();
  const parent = me?.role.audience === "parent";
  // the year on screen: this one, or a past one from the picker
  const fy = useFamilyYear(me?.membershipId ?? null, params.studentId);
  const q = useFetch<MyFees>("/my/fees", { studentId: params.studentId, year: fy.year ?? undefined });
  const d = q.data && fy.isShown(q.data.session) ? q.data : null;

  // the payment under way: started here, or come back to from the payment page
  const [order, setOrder] = useState<OrderView | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const reloadFees = q.reload;
  const check = useCallback(
    async (id: string) => {
      try {
        const o = await api.get<OrderView>(`/my/fees/orders/${id}`);
        setOrder(o);
        if (o.status === "paid") void reloadFees();
      } catch (e) {
        setOrderError(errorMessage(e));
      }
    },
    [reloadFees],
  );
  const asked = params.order;
  useEffect(() => {
    if (asked) void check(asked);
  }, [asked, check]);

  // while it is open: check every few seconds, and at once on coming back to the app
  const waiting = order?.status === "created" ? order.id : null;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void check(waiting), POLL_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void check(waiting);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [waiting, check]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={() => void q.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      >
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        <OfflineBar />
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ gap: 4, flex: 1 }}>
            <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
              {t("fees.title")}
            </Text>
            {d ? (
              <Text style={[font.body, { color: c.mutedForeground }]}>{[d.student.name, d.student.section, d.session.name].filter(Boolean).join(" · ")}</Text>
            ) : null}
          </View>
          <HelpButton topic="fees" />
        </View>
        <YearPicker years={fy.years} value={fy.year} onChange={fy.setYear} />
        {fy.year ? <PastYearNote name={fy.child ? firstName(fy.child.name) : ""} /> : <LeftNote child={fy.child} />}

        {q.error && !d ? (
          <View style={{ gap: 12 }}>
            <Note tone="danger">{q.error}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
          </View>
        ) : !d ? (
          <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
        ) : d.dues.plan !== "published" ? (
          <Box>
            <Empty icon="wallet-outline" title={t("fees.noPlan")} body={t("fees.noPlanBody")} />
          </Box>
        ) : (
          <>
            {order ? <OrderCard order={order} studentId={d.student.id} onCheck={() => void check(order.id)} onDone={() => setOrder(null)} /> : null}
            {orderError ? <Note tone="danger">{orderError}</Note> : null}
            {!order && d.pending ? <PendingNote fees={d} onCheck={() => void q.reload()} /> : null}
            <Summary fees={d} />
            {/* paying needs the internet, and a copy saved on the phone may be behind: no pay list from it */}
            {d.dues.totals.due > 0 && order?.status !== "created" && !fy.year && !q.savedAt ? (
              <PayCard
                fees={d}
                parent={parent}
                onStarted={(o) => {
                  setOrderError(null);
                  setOrder(o);
                }}
              />
            ) : null}
            <CreditNote fees={d} />
            <Instalments fees={d} />
            <Receipts receipts={d.receipts} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Where the payment page sends the parent back to: this screen, with the order to check. */
function withBack(o: OrderView, studentId: string) {
  if (!o.payUrl) return null;
  const back = Linking.createURL("/fees", { queryParams: { studentId, order: o.id } });
  return `${o.payUrl}${o.payUrl.includes("?") ? "&" : "?"}back=${encodeURIComponent(back)}`;
}

/** Open the payment page: in the same tab on the web (it links back), in the browser on a phone. */
async function openPayPage(url: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
  else await Linking.openURL(url);
}

function Summary({ fees }: { fees: MyFees }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const tt = fees.dues.totals;
  const next = fees.dues.next;
  const share = tt.payable ? Math.min(100, (tt.paid / tt.payable) * 100) : 0;
  const yearLine = t("fees.yearLine", { paid: rupees(tt.paid), payable: rupees(tt.payable) });

  if (tt.due <= 0)
    return (
      <Box>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={[styles.big, { backgroundColor: c.successSoft, borderRadius: radius.xl }]}>
            <Ionicons name="checkmark-circle" size={34} color={c.success} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[font.heading, { color: c.foreground }]}>{t("fees.allPaid")}</Text>
            <Text style={[font.small, { color: c.mutedForeground }]}>{t("fees.allPaidBody", { paid: rupees(paidWithFines(fees.dues)) })}</Text>
          </View>
        </View>
      </Box>
    );

  const late = tt.overdue > 0;
  const amount = late ? tt.overdue : (next?.amount ?? tt.due);
  // with dues overdue, the next one still to fall due (not the oldest overdue one)
  const coming = late ? unpaid(fees.dues).find((d) => d.status !== "overdue") : undefined;
  return (
    <Box>
      <View style={{ gap: 6 }} accessible accessibilityLabel={[late ? t("fees.overdue") : t("fees.toPay"), rupees(amount), yearLine].join(". ")}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600" }]}>
            {late ? t("fees.toPay") : next ? t("fees.dueBy", { date: shortDay(next.dueOn, locale) }) : t("fees.toPay")}
          </Text>
          {late ? <Chip label={t("fees.overdue")} color={c.danger} icon="alert-circle" /> : null}
        </View>
        <Text style={{ color: c.foreground, fontSize: 34, fontWeight: "800", letterSpacing: -0.5 }}>{rupees(amount)}</Text>
        {tt.fineOwed > 0 ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("fees.withFine", { fine: rupees(tt.fineOwed) })}</Text> : null}
        {coming ? (
          <Text style={[font.small, { color: c.mutedForeground }]}>
            {t("fees.next", { name: coming.name, amount: rupees(owedOn(coming)), date: shortDay(coming.dueOn, locale) })}
          </Text>
        ) : null}
      </View>
      <View style={[styles.track, { backgroundColor: c.successSoft, marginTop: 14 }]}>
        <View style={[styles.fill, { width: `${share}%`, backgroundColor: c.success }]} />
      </View>
      <Text style={[font.small, { color: c.mutedForeground, marginTop: 6 }]}>{yearLine}</Text>
    </Box>
  );
}

function PayCard({ fees, parent, onStarted }: { fees: MyFees; parent: boolean; onStarted: (o: OrderView) => void }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const open = unpaid(fees.dues);
  const [picked, setPicked] = useState<string[]>(() => defaultPick(fees.dues));
  // the list changed (a payment came in): start again from what is owed now
  const key = open.map((d) => `${d.id}:${owedOn(d)}`).join(",");
  const [was, setWas] = useState(key);
  if (key !== was) {
    setWas(key);
    setPicked(defaultPick(fees.dues));
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = pickTotal(fees.dues, picked);

  if (!parent) return <Note tone="info">{t("fees.studentNote")}</Note>;
  if (!fees.online.enabled) return <Note tone="info">{fees.leftOn ? t("left.pay", { name: firstName(fees.student.name) }) : t("fees.payAtOffice")}</Note>;

  async function pay() {
    if (!picked.length) return setError(t("fees.pickOne"));
    setBusy(true);
    setError(null);
    try {
      const o = await api.post<OrderView>("/my/fees/orders", { studentId: fees.student.id, instalmentIds: picked });
      onStarted(o);
      const url = withBack(o, fees.student.id);
      if (url) await openPayPage(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("fees.payTitle")}</SectionLabel>
      <Box padded={false}>
        {open.map((d, i) => {
          const on = picked.includes(d.id);
          return (
            <Pressable
              key={d.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={[d.name, rupees(owedOn(d)), dueWords(t, d, locale)].join(". ")}
              onPress={() => {
                setError(null);
                setPicked(togglePick(fees.dues, picked, d.id));
              }}
              style={({ pressed }) => [
                styles.payRow,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                pressed && { backgroundColor: c.muted },
              ]}
            >
              <View style={[styles.tick, { borderRadius: radius.sm, borderColor: on ? c.brand : c.border, backgroundColor: on ? c.brand : "transparent" }]}>
                {on ? <Ionicons name="checkmark" size={15} color={c.brandForeground} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{d.name}</Text>
                <Text style={[font.small, { color: d.status === "overdue" ? c.danger : c.mutedForeground }]}>
                  {[dueWords(t, d, locale), d.fine.owed > 0 ? t("fees.withFine", { fine: rupees(d.fine.owed) }) : null].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{rupees(owedOn(d))}</Text>
            </Pressable>
          );
        })}
        <View style={[styles.payFoot, { borderTopColor: c.border }]}>
          {fees.online.provider === "test" ? <Note tone="warning">{t("fees.testGateway")}</Note> : null}
          {error ? <Note tone="danger">{error}</Note> : null}
          <Button label={t("fees.payButton", { amount: rupees(total) })} icon="lock-closed" busy={busy} disabled={!picked.length} onPress={() => void pay()} />
          <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>
            {[t("fees.payHint"), t("fees.lateFine", { rule: fees.lateFine })].join(" ")}
          </Text>
        </View>
      </Box>
    </View>
  );
}

/** "Due by Sat, 10 Oct", or "12 days late". */
function dueWords(t: ReturnType<typeof useT>, d: DueInstalment, locale: "en" | "hi") {
  return d.status === "overdue" ? t("fees.lateBy", { n: d.daysOverdue }) : t("fees.dueBy", { date: shortDay(d.dueOn, locale) });
}

/** The payment under way, or how it ended. */
function OrderCard({ order, studentId, onCheck, onDone }: { order: OrderView; studentId: string; onCheck: () => void; onDone: () => void }) {
  const t = useT();
  const { c, radius } = useTheme();
  const tone = order.status === "paid" ? "success" : order.status === "created" ? "info" : "danger";
  const icon = order.status === "paid" ? "checkmark-circle" : order.status === "created" ? "time" : "close-circle";
  const fg = tone === "success" ? c.success : tone === "info" ? c.info : c.danger;
  const bg = tone === "success" ? c.successSoft : tone === "info" ? c.infoSoft : c.dangerSoft;
  const title = order.status === "paid" ? t("fees.paid") : order.status === "created" ? t("fees.waiting") : t("fees.failed");
  const body =
    order.status === "paid"
      ? t("fees.paidBody", { amount: rupees(order.amount), number: order.receipt?.number ?? "" })
      : order.status === "created"
        ? t("fees.waitingBody")
        : order.status === "expired"
          ? t("fees.expired")
          : (order.error ?? t("fees.failed"));
  const url = order.status === "created" ? withBack(order, studentId) : null;
  return (
    <Box>
      <View style={{ flexDirection: "row", gap: 12 }} accessibilityLiveRegion="polite">
        <View style={[styles.icon, { backgroundColor: bg, borderRadius: radius.md }]}>
          {order.status === "created" ? <ActivityIndicator size="small" color={fg} /> : <Ionicons name={icon} size={20} color={fg} />}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[font.heading, { color: c.foreground }]}>{title}</Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{body}</Text>
          <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap", marginTop: 4 }}>
            {url ? <TextButton label={t("fees.openAgain")} icon="open-outline" onPress={() => void openPayPage(url)} /> : null}
            {order.status === "created" ? <TextButton label={t("fees.checkAgain")} icon="refresh" onPress={onCheck} /> : null}
            {order.status !== "created" ? <TextButton label={t("common.close")} icon="close" onPress={onDone} /> : null}
          </View>
        </View>
      </View>
    </Box>
  );
}

function PendingNote({ fees, onCheck }: { fees: MyFees; onCheck: () => void }) {
  const t = useT();
  const locale = useLocale();
  const p = fees.pending!;
  return (
    <View style={{ gap: 6 }}>
      <Note tone="warning">{t("fees.pending", { amount: rupees(p.amount), when: timeLabel(p.createdAt, locale) })}</Note>
      <View style={{ flexDirection: "row" }}>
        <TextButton label={t("fees.checkAgain")} icon="refresh" onPress={onCheck} />
      </View>
    </View>
  );
}

/** Money paid ahead: brought forward from last year, handed back, carried on, or left. */
function CreditNote({ fees }: { fees: MyFees }) {
  const t = useT();
  const cr = fees.dues.credit;
  const lines = [
    cr.broughtForward > 0 ? t("fees.broughtForward", { amount: rupees(cr.broughtForward), from: cr.from.join(", ") }) : null,
    cr.refunded > 0 ? t("fees.refunded", { amount: rupees(cr.refunded) }) : null,
    cr.carriedForward > 0 ? t("fees.carried", { amount: rupees(cr.carriedForward) }) : null,
    cr.left > 0 ? t("fees.paidAhead", { amount: rupees(cr.left) }) : null,
  ].filter((l): l is string => l !== null);
  if (!lines.length) return null;
  return <Note tone="success">{lines.join(" ")}</Note>;
}

function Instalments({ fees }: { fees: MyFees }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("fees.year")}</SectionLabel>
      <Box padded={false}>
        {fees.dues.instalments.map((d, i) => (
          <InstalmentRow key={d.id} d={d} first={i === 0} open={open === d.id} onToggle={() => setOpen(open === d.id ? null : d.id)} />
        ))}
      </Box>
    </View>
  );
}

function InstalmentRow({ d, first, open, onToggle }: { d: DueInstalment; first: boolean; open: boolean; onToggle: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const chip =
    d.status === "paid" ? (
      <Chip label={d.clearedOn ? t("fees.paidOn", { date: shortDay(d.clearedOn, locale) }) : t("fees.allPaid")} color={c.success} icon="checkmark" />
    ) : d.status === "overdue" ? (
      <Chip label={t("fees.lateBy", { n: d.daysOverdue })} color={c.danger} />
    ) : (
      <Chip label={t("fees.dueBy", { date: shortDay(d.dueOn, locale) })} color={c.info} />
    );
  return (
    <View style={!first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={[d.name, rupees(d.payable), open ? t("fees.hideLines") : t("fees.showLines")].join(". ")}
        onPress={onToggle}
        style={({ pressed }) => [styles.inst, pressed && { backgroundColor: c.muted }]}
      >
        <View style={{ flex: 1, gap: 5 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "600", flex: 1 }]}>{d.name}</Text>
            <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{rupees(d.payable)}</Text>
          </View>
          {chip}
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={c.mutedForeground} />
      </Pressable>
      {open ? (
        <View style={[styles.lines, { backgroundColor: c.muted }]}>
          {d.lines.map((l) => (
            <View key={l.headId} style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={[font.small, { color: c.foreground }]}>{l.head}</Text>
                {l.concession > 0 ? (
                  <Text style={[font.small, { color: c.success, fontSize: 12 }]}>{`${t("fees.concession")}: −${rupees(l.concession)}`}</Text>
                ) : null}
              </View>
              <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{rupees(l.payable)}</Text>
            </View>
          ))}
          {d.credit > 0 ? (
            <View style={styles.line}>
              <Text style={[font.small, { color: c.success, flex: 1 }]}>{t("fees.creditUsed")}</Text>
              <Text style={[font.small, { color: c.success, fontWeight: "600" }]}>{`−${rupees(d.credit)}`}</Text>
            </View>
          ) : null}
          {d.fine.amount > 0 ? (
            <View style={styles.line}>
              <Text style={[font.small, { color: c.foreground, flex: 1 }]}>{d.fine.waived >= d.fine.amount ? t("fees.fineWaived") : t("fees.fine")}</Text>
              {d.fine.waived >= d.fine.amount ? (
                <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600", textDecorationLine: "line-through" }]}>{rupees(d.fine.amount)}</Text>
              ) : (
                <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{rupees(d.fine.amount - d.fine.waived)}</Text>
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Receipts({ receipts }: { receipts: MyReceipt[] }) {
  const t = useT();
  const { c } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("fees.receipts")}</SectionLabel>
      {receipts.length === 0 ? (
        <Text style={[font.small, { color: c.mutedForeground }]}>{t("fees.noReceipts")}</Text>
      ) : (
        <Box padded={false}>
          {receipts.map((r, i) => (
            <ReceiptRow key={r.id} r={r} first={i === 0} />
          ))}
        </Box>
      )}
    </View>
  );
}

function ReceiptRow({ r, first }: { r: MyReceipt; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const cancelled = r.status === "cancelled";
  async function open() {
    setBusy(true);
    setError(null);
    try {
      await openFetched(async () => (await api.get<FileLink>(`/my/fees/receipts/${r.id}`)).url);
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <View style={!first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[t("fees.openReceipt", { number: r.number }), rupees(r.amount), shortDay(r.paidOn, locale), cancelled ? t("fees.cancelled") : null]
          .filter(Boolean)
          .join(". ")}
        disabled={!r.ready || busy}
        onPress={() => void open()}
        style={({ pressed }) => [styles.receipt, pressed && { backgroundColor: c.muted }]}
      >
        <View style={[styles.icon, { backgroundColor: cancelled ? c.muted : c.accent, borderRadius: radius.md }]}>
          {busy ? (
            <ActivityIndicator size="small" color={c.brand} />
          ) : (
            <Ionicons name="receipt-outline" size={18} color={cancelled ? c.mutedForeground : c.brand} />
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={[
              font.body,
              { color: cancelled ? c.mutedForeground : c.foreground, fontWeight: "600", textDecorationLine: cancelled ? "line-through" : "none" },
            ]}
          >
            {rupees(r.amount)}
          </Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{[r.number, shortDay(r.paidOn, locale), t(`mode.${r.mode}` as Key)].join(" · ")}</Text>
        </View>
        {cancelled ? <Chip label={t("fees.cancelled")} color={c.danger} /> : !r.ready ? <Chip label={t("fees.making")} color={c.mutedForeground} /> : null}
        {r.ready ? <Ionicons name="open-outline" size={17} color={c.mutedForeground} /> : null}
      </Pressable>
      {error ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
          <Note tone="danger">{error}</Note>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 20, gap: 22, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  big: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  payRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  tick: { width: 22, height: 22, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  payFoot: { padding: 14, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  icon: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  inst: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  lines: { paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
  line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  receipt: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
});
