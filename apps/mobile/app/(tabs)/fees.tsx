import Ionicons from "@expo/vector-icons/Ionicons";
import { type DueInstalment, type FileLink, type MyFees, type MyReceipt, type OrderView, rupees } from "@erp/contracts";
import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, Empty, SectionLabel, TextButton } from "../../src/components/kit";
import { HelpButton } from "../../src/components/tour";
import { FamilyHeader, NoChild, useShownChild } from "../../src/components/family-header";
import { Button, Note } from "../../src/components/ui";
import { OfflineBar } from "../../src/components/offline-bar";
import { LeftNote, PastYearNote, YearPicker } from "../../src/components/year-picker";
import { type Key, useLocale, useT } from "../../src/i18n";
import { api, errorMessage } from "../../src/lib/api";
import { useFamilyYear } from "../../src/lib/children";
import { defaultPick, owedOn, paidWithFines, pickTotal, togglePick, unpaid } from "../../src/lib/fees";
import { firstName, shortDay, timeLabel } from "../../src/lib/format";
import { openFetched } from "../../src/lib/open-file";
import { useSession } from "../../src/lib/session";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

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
  // the child on screen: the one a link names (back from the payment page, an alert), then the one picked
  const { kids, child, studentId, ready } = useShownChild(params.studentId);
  // the year on screen: this one, or a past one from the picker
  const fy = useFamilyYear(me?.membershipId ?? null, child?.id);
  const q = useFetch<MyFees>(ready ? "/my/fees" : null, { studentId, year: fy.year ?? undefined });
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
        <FamilyHeader kids={kids} child={child} right={<HelpButton topic="fees" />} />
        <OfflineBar />
        <YearPicker years={fy.years} value={fy.year} onChange={fy.setYear} />
        {fy.year ? <PastYearNote name={fy.child ? firstName(fy.child.name) : ""} /> : <LeftNote child={fy.child} />}

        <NoChild kids={kids} />
        {!ready ? null : q.error && !d ? (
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
            <DueCard
              fees={d}
              parent={parent}
              // paying needs the internet, and a copy saved on the phone may be behind: no paying from it
              canPay={order?.status !== "created" && !fy.year && !q.savedAt}
              onStarted={(o) => {
                setOrderError(null);
                setOrder(o);
              }}
            />
            <CreditNote fees={d} />
            <Receipts receipts={d.receipts} />
            <Instalments fees={d} />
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

/**
 * What is owed now and paying it, in one card: what it is for, the amount
 * (the ticked instalments' total while a parent can pay), what is already
 * paid, the instalments to tick when more than one is open, and the button.
 */
function DueCard({ fees, parent, canPay, onStarted }: { fees: MyFees; parent: boolean; canPay: boolean; onStarted: (o: OrderView) => void }) {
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
  const tt = fees.dues.totals;

  if (tt.due <= 0)
    return (
      <Box style={styles.paidCard}>
        <View style={[styles.big, { backgroundColor: c.brandSoft, borderRadius: radius.lg }]}>
          <Ionicons name="checkmark" size={28} color={c.foreground} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[font.heading, { color: c.foreground }]}>{t("fees.allPaid")}</Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{t("fees.allPaidBody", { paid: rupees(paidWithFines(fees.dues)) })}</Text>
        </View>
      </Box>
    );

  const late = tt.overdue > 0;
  const paying = parent && fees.online.enabled && canPay;
  // what the amount is for: the ticked instalments while paying, else everything overdue or the next one due
  const shown = paying ? open.filter((d) => picked.includes(d.id)) : late ? open.filter((d) => d.status === "overdue") : open.slice(0, 1);
  const amount = paying ? pickTotal(fees.dues, picked) : shown.reduce((n, d) => n + owedOn(d), 0);
  const one = shown.length === 1 ? shown[0]! : null;
  const label = one ? t("fees.toPayFor", { name: one.name }) : t("fees.toPay");
  const paidLine =
    one && one.paid > 0
      ? t("fees.partPaid", { paid: rupees(one.paid), of: rupees(one.payable) })
      : t("fees.yearLine", { paid: rupees(tt.paid), payable: rupees(tt.payable) });
  const fine = shown.reduce((n, d) => n + d.fine.owed, 0);
  // with dues overdue, the next one still to fall due
  const coming = !paying && late ? open.find((d) => d.status !== "overdue") : undefined;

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
    <Box style={{ gap: 0 }}>
      <View accessible accessibilityLabel={[label, late ? t("fees.overdue") : null, rupees(amount), paidLine].filter(Boolean).join(". ")} style={{ gap: 2 }}>
        <View style={styles.cardTop}>
          <Text style={[font.small, { color: c.mutedForeground, flex: 1 }]}>{label}</Text>
          {late ? (
            <Chip label={t("fees.overdue")} color={c.danger} />
          ) : one ? (
            <Text style={[font.small, { color: c.mutedForeground }]}>{dueWords(t, one, locale)}</Text>
          ) : null}
        </View>
        <Text style={[font.amount, { color: c.foreground }]}>{rupees(amount)}</Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{paidLine}</Text>
        {fine > 0 ? <Text style={[font.small, { color: c.danger }]}>{t("fees.withFine", { fine: rupees(fine) })}</Text> : null}
        {coming ? (
          <Text style={[font.small, { color: c.mutedForeground }]}>
            {t("fees.next", { name: coming.name, amount: rupees(owedOn(coming)), date: shortDay(coming.dueOn, locale) })}
          </Text>
        ) : null}
      </View>

      {paying && open.length > 1 ? (
        <View style={[styles.ticks, { borderColor: c.border }]}>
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
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <View
                  style={[styles.tick, { borderRadius: radius.sm, borderColor: on ? c.brandFill : c.input, backgroundColor: on ? c.brandFill : "transparent" }]}
                >
                  {on ? <Ionicons name="checkmark" size={15} color={c.brandForeground} /> : null}
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{d.name}</Text>
                  <Text style={[font.small, { color: d.status === "overdue" ? c.danger : c.mutedForeground }]}>{dueWords(t, d, locale)}</Text>
                </View>
                <Text style={[font.mono, { color: c.foreground, fontSize: 13.5 }]}>{rupees(owedOn(d))}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={{ gap: 10, marginTop: 16 }}>
        {!parent ? (
          <Note tone="info">{t("fees.studentNote")}</Note>
        ) : !fees.online.enabled ? (
          <Note tone="info">{fees.leftOn ? t("left.pay", { name: firstName(fees.student.name) }) : t("fees.payAtOffice")}</Note>
        ) : paying ? (
          <>
            {fees.online.provider === "test" ? <Note tone="warning">{t("fees.testGateway")}</Note> : null}
            {error ? <Note tone="danger">{error}</Note> : null}
            <Button label={t("fees.payButton", { amount: rupees(amount) })} busy={busy} disabled={!picked.length} onPress={() => void pay()} />
            <View accessible accessibilityLabel={t("fees.ways")} style={styles.ways}>
              <Ionicons name="lock-closed" size={12} color={c.mutedForeground} />
              <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{t("fees.methods")}</Text>
            </View>
            <Text style={[font.small, { color: c.mutedForeground, fontSize: 12, textAlign: "center" }]}>
              {[open.length > 1 ? t("fees.payHint") : null, t("fees.lateFine", { rule: fees.lateFine })].filter(Boolean).join(" ")}
            </Text>
          </>
        ) : null}
      </View>
    </Box>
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
    <Box style={{ paddingBottom: receipts.length ? 4 : 16 }}>
      <Text accessibilityRole="header" style={[font.section, { color: c.foreground, marginBottom: 4 }]}>
        {t("fees.receipts")}
      </Text>
      {receipts.length === 0 ? (
        <Text style={[font.small, { color: c.mutedForeground }]}>{t("fees.noReceipts")}</Text>
      ) : (
        receipts.map((r, i) => <ReceiptRow key={r.id} r={r} first={i === 0} />)
      )}
    </Box>
  );
}

function ReceiptRow({ r, first }: { r: MyReceipt; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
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
        style={({ pressed }) => [styles.receipt, { opacity: pressed ? 0.7 : 1 }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[font.body, { color: cancelled ? c.mutedForeground : c.foreground, fontWeight: "600" }]}>
            {[shortDay(r.paidOn, locale), t(`mode.${r.mode}` as Key)].join(", ")}
          </Text>
          <Text style={[font.mono, { color: c.mutedForeground, fontSize: 12 }]}>{r.number}</Text>
        </View>
        {cancelled ? <Chip label={t("fees.cancelled")} color={c.danger} /> : !r.ready ? <Chip label={t("fees.making")} color={c.mutedForeground} /> : null}
        {busy ? <ActivityIndicator size="small" color={c.brand} /> : null}
        <Text
          style={[
            font.mono,
            { color: cancelled ? c.mutedForeground : c.foreground, fontSize: 14, fontWeight: "600", textDecorationLine: cancelled ? "line-through" : "none" },
          ]}
        >
          {rupees(r.amount)}
        </Text>
      </Pressable>
      {error ? (
        <View style={{ paddingBottom: 12 }}>
          <Note tone="danger">{error}</Note>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 16, paddingTop: 12, gap: 16, maxWidth: 520, width: "100%", alignSelf: "center", paddingBottom: 32 },
  big: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  paidCard: { flexDirection: "row", alignItems: "center", gap: 14 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 22 },
  ticks: { marginTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  payRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  tick: { width: 22, height: 22, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  ways: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  icon: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  inst: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  lines: { paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
  line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  receipt: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, minHeight: 56 },
});
