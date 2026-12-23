import Ionicons from "@expo/vector-icons/Ionicons";
import {
  type AttendanceToday,
  type CalendarView,
  type ClassTestList,
  type DayPeriod,
  type Me,
  type MyAttendance,
  type MyCalendar,
  type MyChild,
  type MyExams,
  type MyFees,
  type MyHomework,
  type MyLessonDay,
  type MySheets,
  type MyTimetable,
  type RequestList,
  fmtMarks,
  rupees,
  subjectColor,
  toMinutes,
} from "@erp/contracts";
import { router } from "expo-router";
import { type ComponentProps, type ReactNode, useEffect, useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useT } from "../i18n";
import { STATUS_KEY, statusColor, statusSoft } from "../lib/attendance";
import { KIND_ICON, comingUp, kindSoft, kindTint, timeWords } from "../lib/calendar";
import { feesLine } from "../lib/fees";
import { addDays, clockLabel, indiaDate, indiaMinutes, shortDay, timeLabel } from "../lib/format";
import { dueWords, postedToday, splitHomework } from "../lib/lessons";
import { countdown, isFresh, splitExams, splitTests, testMark } from "../lib/marks";
import { homeKind, seesRequests } from "../lib/home-features";
import { type DayEntry, nowAndNext, rollRows, withCovers } from "../lib/periods";
import { useRegistersOnPhone, useWhenAnySent } from "../lib/offline";
import { offlineToday } from "../lib/offline-core";
import { KIND_KEY } from "../lib/requests";
import { useFetch } from "../lib/use-fetch";
import { font, useTheme } from "../theme";
import { Box, Chip, SectionLabel, TextButton } from "./kit";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** One tappable row of a home card: an icon, two lines and something on the right. */
function Row({
  icon,
  tint,
  soft,
  title,
  line,
  right,
  onPress,
  first,
  label,
}: {
  icon: IconName;
  tint: string;
  soft: string;
  title: string;
  line?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  first?: boolean;
  label?: string;
}) {
  const { c, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        { backgroundColor: pressed ? c.muted : "transparent" },
      ]}
    >
      <View style={[styles.rowIcon, { backgroundColor: soft, borderRadius: radius.md }]}>
        <Ionicons name={icon} size={18} color={tint} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{title}</Text>
        {typeof line === "string" ? <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text> : line}
      </View>
      {right}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} /> : null}
    </Pressable>
  );
}

/** Reload when the home is pulled down. */
function usePull(pull: number, ...reloads: (() => unknown)[]) {
  useEffect(() => {
    if (pull) for (const r of reloads) void r();
    // only a new pull reloads
  }, [pull]);
}

/* ------------------------------------------------------------- teacher */

/** A teacher's day: the registers they mark, the marks waiting on them, then their periods with the one on now. */
export function TeacherToday({ me, pull }: { me: Me; pull: number }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const marks = me.modules.includes("attendance") && Boolean(me.permissions["attendance.mark"]);
  const hasTimetable = me.modules.includes("timetable");
  const logs = me.modules.includes("homework") && Boolean(me.permissions["homework.post"]);
  // registers and sheets keep a copy on the phone, so Home still leads to them with no signal
  const day = useFetch<AttendanceToday>(marks ? "/attendance/today" : null, undefined, { keep: true });
  const week = useFetch<MyTimetable>(hasTimetable ? "/my/timetable" : null);
  const lessons = useFetch<MyLessonDay>(logs ? "/daily-log/mine" : null);
  const examMarks = me.modules.includes("exams") && Boolean(me.permissions["marks.enter"] || me.permissions["marks.verify"]);
  const sheets = useFetch<MySheets>(examMarks ? "/marks/mine" : null, undefined, { keep: true });
  const setsTests = me.modules.includes("exams") && Boolean(me.permissions["tests.manage"]);
  const tests = useFetch<ClassTestList>(setsTests ? "/tests" : null, { status: "upcoming", limit: 1 });
  usePull(pull, day.refresh, week.refresh, lessons.refresh, sheets.refresh, tests.refresh);
  const logOf = new Map((lessons.data?.periods ?? []).map((p) => [`${p.section.id}:${p.periodNo}`, p]));

  const todayDate = indiaDate();
  const dayData = useMemo(() => (day.data && day.savedAt ? offlineToday(day.data, todayDate) : day.data), [day.data, day.savedAt, todayDate]);
  const onPhone = useRegistersOnPhone(todayDate);
  // a register or mark sheet saved with no signal has reached the school: show it marked
  useWhenAnySent(["register", "roll", "marks"], () => {
    void day.reload();
    void week.reload();
    void sheets.reload();
  });
  const mine = dayData?.sections.filter((s) => s.canMark) ?? [];
  // the periods and registers taken today for absent colleagues come in with the teacher's own
  const { periods: today, registers: coverFor } = week.data
    ? withCovers(week.data.entries, week.data.covers, week.data.todayDay)
    : { periods: [], registers: new Map<string, string>() };
  const { sorted, current, next } = nowAndNext(today);
  const away = week.data?.awayToday;
  const rolls = marks && week.data ? rollRows(week.data.rolls, today) : [];
  const rollNow = current ? rolls.find((r) => r.sectionId === current.section.id && r.periodNo === current.periodNo) : undefined;

  return (
    <>
      {away ? (
        <Box padded={false}>
          <Row
            first
            icon="person-remove-outline"
            tint={c.warning}
            soft={c.warningSoft}
            title={t("today.awayTitle")}
            line={[away.reason, away.periods ? t("today.awayCovered", { covered: away.covered, periods: away.periods }) : t("today.awayNone")]
              .filter(Boolean)
              .join(" · ")}
          />
        </Box>
      ) : null}

      {marks && mine.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{t("today.registers")}</SectionLabel>
          <Box padded={false}>
            {mine.map((s, i) => {
              const open = s.state === "open";
              const phone = !s.marked && onPhone.has(s.section.id);
              const state = s.marked
                ? `${t("today.markedAt", { time: s.markedAt ? timeLabel(s.markedAt, locale) : "" })} · ${t("today.counts", { present: s.counts.present + s.counts.late, absent: s.counts.absent })}`
                : phone
                  ? t("off.classWaiting")
                  : open
                    ? t("today.notMarked")
                    : (s.reason ?? "");
              const forName = coverFor.get(s.section.id);
              const line = forName ? `${t("today.coverFor", { name: forName })} · ${state}` : state;
              return (
                <Row
                  key={s.section.id}
                  first={i === 0}
                  icon={s.marked ? "checkmark-circle" : phone ? "phone-portrait-outline" : open ? "clipboard-outline" : "moon-outline"}
                  tint={s.marked ? c.success : open ? c.warning : c.mutedForeground}
                  soft={s.marked ? c.successSoft : open ? c.warningSoft : c.muted}
                  title={s.section.label}
                  line={line}
                  label={`${s.section.label}. ${line}`}
                  onPress={() => router.push(`/register/${s.section.id}`)}
                  right={
                    !s.marked && open && !phone ? (
                      <View style={[styles.pill, { backgroundColor: c.brand, borderRadius: radius.lg }]}>
                        <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{t("today.mark")}</Text>
                      </View>
                    ) : null
                  }
                />
              );
            })}
          </Box>
        </View>
      ) : null}

      {rolls.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{`${t("today.rolls")} · ${rolls.filter((r) => r.taken).length}/${rolls.length}`}</SectionLabel>
          <Box padded={false}>
            {rolls.map((r, i) => {
              const state = r.taken ? (r.missing ? t("today.rollMissing", { n: r.missing }) : t("today.rollTaken")) : t("today.rollNotTaken");
              const line = [r.coverFor ? t("today.coverFor", { name: r.coverFor }) : null, r.subject, r.starts ? clockLabel(r.starts, locale) : null, state]
                .filter(Boolean)
                .join(" · ");
              const title = t("today.rollTitle", { no: r.periodNo, section: r.section });
              const now = r === rollNow;
              return (
                <Row
                  key={`${r.sectionId}:${r.periodNo}`}
                  first={i === 0}
                  icon={r.taken ? "checkmark-circle" : "people-outline"}
                  tint={r.taken ? c.success : now ? c.brand : c.warning}
                  soft={r.taken ? c.successSoft : now ? c.accent : c.warningSoft}
                  title={title}
                  line={line}
                  label={`${title}. ${line}`}
                  onPress={() => router.push({ pathname: "/roll", params: { sectionId: r.sectionId, periodNo: String(r.periodNo) } })}
                  right={
                    !r.taken ? (
                      <View style={[styles.pill, { backgroundColor: now ? c.brand : c.muted, borderRadius: radius.lg }]}>
                        <Text style={{ color: now ? c.brandForeground : c.foreground, fontWeight: "700", fontSize: 13 }}>{t("today.takeRoll")}</Text>
                      </View>
                    ) : null
                  }
                />
              );
            })}
          </Box>
        </View>
      ) : null}

      {sheets.data || tests.data ? <MarksCard d={sheets.data ?? null} tests={tests.data ?? null} /> : null}

      <RequestsCard me={me} pull={pull} />

      {hasTimetable && week.data ? (
        <View style={{ gap: 10 }}>
          <SectionLabel
            right={
              <View style={{ flexDirection: "row", gap: 14 }}>
                {logs ? <TextButton label={t("today.dailyLog")} onPress={() => router.push("/log")} /> : null}
                <TextButton label={t("today.week")} onPress={() => router.push("/timetable")} />
              </View>
            }
          >
            {lessons.data && lessons.data.toLog > 0
              ? `${t("today.periods")} · ${t("today.loggedOf", { logged: lessons.data.logged, total: lessons.data.logged + lessons.data.toLog })}`
              : t("today.periods")}
          </SectionLabel>
          <Box padded={false}>
            {week.data.closedToday ? (
              <Row first icon="sunny-outline" tint={c.info} soft={c.infoSoft} title={t("home.noSchool")} line={week.data.closedToday} />
            ) : sorted.length === 0 ? (
              <Row first icon="cafe-outline" tint={c.mutedForeground} soft={c.muted} title={t("today.noPeriods")} />
            ) : (
              sorted.map((e, i) => {
                const log = logOf.get(`${e.section.id}:${e.periodNo}`);
                return (
                  <PeriodRow
                    key={`${e.section.id}:${e.periodNo}`}
                    e={e}
                    first={i === 0}
                    now={e === current}
                    next={!current && e === next}
                    teacher
                    log={log}
                    onPress={
                      log && (log.canLog || log.log)
                        ? () =>
                            router.push({
                              pathname: "/lesson",
                              params: { sectionId: e.section.id, subjectId: log.subject?.id ?? "", date: lessons.data!.date, periodNo: String(e.periodNo) },
                            })
                        : undefined
                    }
                  />
                );
              })
            )}
          </Box>
        </View>
      ) : null}

      {logs && !hasTimetable && lessons.data ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{t("today.dailyLog")}</SectionLabel>
          <Box padded={false}>
            <Row
              first
              icon="create-outline"
              tint={c.brand}
              soft={c.accent}
              title={t("today.dailyLog")}
              line={
                lessons.data.toLog ? t("log.summary", { logged: lessons.data.logged, total: lessons.data.logged + lessons.data.toLog }) : t("log.allLogged")
              }
              onPress={() => router.push("/log")}
            />
          </Box>
        </View>
      ) : null}
    </>
  );
}

/**
 * The marks waiting on a teacher: papers and tests written and not sent in,
 * sheets to check, any sent back to fix; and for one who sets class tests,
 * the next test coming up.
 */
function MarksCard({ d: sheets, tests }: { d: MySheets | null; tests: ClassTestList | null }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const d: MySheets = sheets ?? { today: "", toEnter: [], toCheck: [], upcoming: [], done: [] };
  const total = d.toEnter.length + d.toCheck.length + d.upcoming.length + d.done.length;
  const next = tests?.items[0];
  const testsLine = next
    ? t("tests.homeNext", { section: next.section.label, subject: next.subject.name, name: next.name, date: shortDay(next.date, locale) })
    : t("tests.homeSet");
  const testsRow = tests ? (
    <Row
      first={total === 0}
      icon="calendar-outline"
      tint={c.info}
      soft={c.infoSoft}
      title={tests.counts.upcoming > 1 ? `${t("tests.title")} · ${t("tests.homeCount", { n: tests.counts.upcoming })}` : t("tests.title")}
      line={testsLine}
      label={[t("tests.title"), testsLine].join(". ")}
      onPress={() => router.push(next || !tests.canCreate ? "/tests" : "/test-new")}
    />
  ) : null;
  if (total === 0) {
    return testsRow ? (
      <View style={{ gap: 10 }}>
        <SectionLabel>{t("marks.title")}</SectionLabel>
        <Box padded={false}>{testsRow}</Box>
      </View>
    ) : null;
  }
  const back = d.toEnter.filter((s) => s.returnNote).length;
  const waiting = d.toEnter.length + d.toCheck.length;
  const line = waiting
    ? [d.toEnter.length ? t("marks.homeToEnter", { n: d.toEnter.length }) : null, d.toCheck.length ? t("marks.homeToCheck", { n: d.toCheck.length }) : null]
        .filter(Boolean)
        .join(" · ")
    : d.upcoming.length
      ? t("marks.homeNext", { n: d.upcoming.length })
      : t("marks.allIn");
  const first = d.toEnter[0] ?? d.toCheck[0];
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("marks.title")}</SectionLabel>
      <Box padded={false}>
        <Row
          first
          icon={waiting ? "create" : "checkmark-done"}
          tint={back ? c.warning : waiting ? c.brand : c.success}
          soft={back ? c.warningSoft : waiting ? c.accent : c.successSoft}
          title={first ? `${first.section.label} ${first.subject.name}${waiting > 1 ? ` ${t("marks.homeMore", { n: waiting - 1 })}` : ""}` : t("marks.title")}
          line={line}
          label={[t("marks.title"), line, back ? t("marks.homeSentBack", { n: back }) : null].filter(Boolean).join(". ")}
          onPress={() => (waiting === 1 && first ? router.push({ pathname: "/marks/[id]", params: { id: first.id } }) : router.push("/marks"))}
          right={
            back ? (
              <Chip label={t("marks.homeSentBack", { n: back })} color={c.warning} icon="arrow-undo" />
            ) : waiting ? (
              <View style={[styles.pill, { backgroundColor: c.brand, borderRadius: radius.lg }]}>
                <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{t(d.toEnter.length ? "marks.enter" : "marks.check")}</Text>
              </View>
            ) : null
          }
        />
        {testsRow}
      </Box>
    </View>
  );
}

function PeriodRow({
  e,
  first,
  now,
  next,
  teacher,
  log,
  onPress,
}: {
  e: DayEntry;
  first: boolean;
  now: boolean;
  next: boolean;
  teacher?: boolean;
  log?: DayPeriod;
  onPress?: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const color = subjectColor(e.subject ?? e.label ?? "");
  const title = teacher ? e.section.label : (e.subject ?? e.label ?? t("tt.free"));
  const line = teacher ? (e.subject ?? e.label ?? "") : (e.teacher ?? "");
  // cover: taken for an absent colleague, or (the teacher away) taken by one
  const cover = e.coverFor
    ? t("today.coverFor", { name: e.coverFor })
    : log?.cover && !log.cover.mine
      ? t("today.coveredBy", { name: log.cover.teacher })
      : null;
  const logged = Boolean(log?.log);
  // a period can be logged once it has begun
  const due = Boolean(log?.canLog) && !logged && toMinutes(e.starts) <= indiaMinutes();
  const state = logged ? t("today.logged") : now ? t("today.now") : due ? t("today.log") : next ? t("today.next") : "";
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[clockLabel(e.starts, locale), title, line, cover, state].filter(Boolean).join(". ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.period,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        now && { backgroundColor: c.accent },
        pressed && { backgroundColor: c.muted },
      ]}
    >
      <View style={{ width: 64 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{clockLabel(e.starts, locale)}</Text>
        <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{clockLabel(e.ends, locale)}</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: color }]} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{title}</Text>
        {line ? <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text> : null}
        {cover ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
            <Ionicons name="swap-horizontal" size={13} color={e.coverFor ? c.warning : c.mutedForeground} />
            <Text style={[font.small, { color: e.coverFor ? c.warning : c.mutedForeground, fontWeight: e.coverFor ? "600" : "400" }]}>{cover}</Text>
          </View>
        ) : null}
      </View>
      {logged ? (
        <Chip label={t("today.logged")} color={c.success} icon="checkmark" />
      ) : now ? (
        <Chip label={t("today.now")} color={c.brand} solid />
      ) : due ? (
        <View style={[styles.pill, { backgroundColor: c.brand, borderRadius: radius.lg }]}>
          <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{t("today.log")}</Text>
        </View>
      ) : next ? (
        <Chip label={t("today.next")} color={c.mutedForeground} />
      ) : null}
    </Pressable>
  );
}

/* ------------------------------------------------------------- office staff */

/** The principal's or office's glance at the school's day. */
export function StaffToday({ me, pull }: { me: Me; pull: number }) {
  const t = useT();
  const { c, radius } = useTheme();
  const sees = me.modules.includes("attendance") && me.permissions["attendance.view"] === "all";
  const day = useFetch<AttendanceToday>(sees ? "/attendance/today" : null);
  usePull(pull, day.refresh);
  if (!sees || !day.data) return null;
  const tot = day.data.totals;
  const present = tot.present + tot.late;
  const pct = present + tot.absent ? Math.round((present / (present + tot.absent)) * 100) : null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("today.school")}</SectionLabel>
      <Box>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <View style={[styles.big, { backgroundColor: c.successSoft, borderRadius: radius.xl }]}>
            <Text style={{ color: c.success, fontSize: 22, fontWeight: "800" }}>{pct === null ? "–" : `${pct}%`}</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
              {tot.marked ? t("today.schoolMarked", { marked: tot.marked, open: tot.open }) : t("today.schoolNone")}
            </Text>
            {tot.marked ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("today.schoolAway", { n: tot.absent })}</Text> : null}
          </View>
        </View>
      </Box>
    </View>
  );
}

/** Requests from parents waiting for this teacher (or the office) to answer, and how many are late. */
export function RequestsCard({ me, pull }: { me: Me; pull: number }) {
  const t = useT();
  const { c, radius } = useTheme();
  const q = useFetch<RequestList>(seesRequests(me) ? "/requests" : null, { status: "open", limit: 1 });
  usePull(pull, q.refresh);
  if (!q.data) return null;
  const { open, overdue } = q.data.counts;
  const line = open === 0 ? t("today.requestsNone") : open === 1 ? t("today.requestWaiting") : t("today.requestsWaiting", { n: open });
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("today.requests")}</SectionLabel>
      <Box padded={false}>
        <Row
          first
          icon={open ? "chatbox-ellipses" : "checkmark-done"}
          tint={overdue ? c.danger : open ? c.warning : c.success}
          soft={overdue ? c.dangerSoft : open ? c.warningSoft : c.successSoft}
          title={line}
          line={q.data.items[0] ? `${q.data.items[0].student.name} · ${t(KIND_KEY[q.data.items[0].kind])}` : t("req.allDoneBody")}
          label={`${t("today.requests")}. ${line}`}
          onPress={() => router.push("/requests")}
          right={
            overdue ? (
              <Chip label={t("today.requestsOverdue", { n: overdue })} color={c.danger} icon="alarm-outline" />
            ) : open ? (
              <View style={[styles.pill, { backgroundColor: c.brand, borderRadius: radius.lg }]}>
                <Text style={{ color: c.brandForeground, fontWeight: "700", fontSize: 13 }}>{open}</Text>
              </View>
            ) : null
          }
        />
      </Box>
    </View>
  );
}

/* ------------------------------------------------------------- families */

/** A child's day for a parent (or a student's own): today's mark and the period on now. */
export function FamilyToday({ me, child, pull }: { me: Me; child: MyChild | null; pull: number }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const parent = me.role.audience === "parent";
  const query = parent && child ? { studentId: child.id } : undefined;
  // a child who has left has past records only (below), nothing for today
  const ready = Boolean(child?.classLabel) && !child?.left;
  const hasAttendance = me.modules.includes("attendance");
  const hasTimetable = me.modules.includes("timetable");
  const att = useFetch<MyAttendance>(ready && hasAttendance ? "/my/attendance" : null, query);
  const tt = useFetch<MyTimetable>(ready && hasTimetable ? "/my/timetable" : null, query);
  const hw = useFetch<MyHomework>(ready && me.modules.includes("homework") ? "/my/homework" : null, query);
  const ex = useFetch<MyExams>(ready && me.modules.includes("exams") ? "/my/exams" : null, query);
  const fe = useFetch<MyFees>(ready && me.modules.includes("fees") ? "/my/fees" : null, query);
  usePull(pull, att.refresh, tt.refresh, hw.refresh, ex.refresh, fe.refresh);
  if (child?.left) return <PastRecords me={me} child={child} />;
  if (!child || !ready || (!att.data && !tt.data && !hw.data && !ex.data && !fe.data)) return null;

  const todayIso = indiaDate();
  const mark = att.data?.days.find((d) => d.date === todayIso);
  const go = (path: "/attendance" | "/timetable" | "/homework" | "/exams" | "/fees") =>
    router.push(parent ? { pathname: path, params: { studentId: child.id } } : path);

  let attRow: ReactNode = null;
  if (att.data && att.data.student.id === child.id) {
    const closed = mark && mark.state !== "open" && mark.state !== "future";
    const status = mark?.status ?? null;
    const pct = att.data.summary.percent === null ? null : Math.round(att.data.summary.percent);
    const pctLine = pct === null ? undefined : t("home.monthPercent", { n: pct });
    const state = status ? t(STATUS_KEY[status]) : closed ? t("home.noSchool") : t("home.notMarkedYet");
    attRow = (
      <Row
        first
        icon="calendar"
        tint={status ? statusColor(c, status) : c.brand}
        soft={status ? statusSoft(c, status) : c.accent}
        title={t("home.attToday")}
        line={pctLine}
        label={[t("home.attToday"), state, pctLine].filter(Boolean).join(". ")}
        onPress={() => go("/attendance")}
        right={status ? <Chip label={state} color={statusColor(c, status)} /> : <Text style={[font.small, { color: c.mutedForeground }]}>{state}</Text>}
      />
    );
  }

  let ttRow: ReactNode = null;
  if (tt.data && tt.data.title === child.classLabel) {
    const today = tt.data.entries.filter((e) => e.day === tt.data!.todayDay);
    const { sorted, current, next } = nowAndNext(today);
    const line = tt.data.closedToday
      ? t("home.noSchool")
      : current
        ? t("home.nowPeriod", { subject: current.subject ?? current.label ?? t("tt.free") })
        : next
          ? t("home.nextPeriod", { subject: next.subject ?? next.label ?? t("tt.free"), time: clockLabel(next.starts, locale) })
          : sorted.length
            ? t("home.dayOver")
            : t("home.noSchool");
    const count = sorted.length && !tt.data.closedToday ? t("home.periodsToday", { n: sorted.length }) : null;
    ttRow = (
      <Row
        first={!attRow}
        icon="time"
        tint={c.info}
        soft={c.infoSoft}
        title={t("tt.title")}
        line={line}
        label={[t("tt.title"), line, count].filter(Boolean).join(". ")}
        onPress={() => go("/timetable")}
        right={count ? <Text style={[font.small, { color: c.mutedForeground }]}>{count}</Text> : null}
      />
    );
  }

  let hwRow: ReactNode = null;
  if (hw.data && hw.data.student.id === child.id) {
    const { due } = splitHomework(hw.data.items, hw.data.today);
    const soonest = due[0];
    const when = soonest ? dueWords(soonest.dueOn, hw.data.today) : null;
    const line = soonest
      ? [soonest.subject?.name ?? t("hw.general"), when ? t(when.key, { date: when.date ? shortDay(when.date, locale) : "" }) : null]
          .filter(Boolean)
          .join(" · ")
      : postedToday(hw.data.items, hw.data.today)
        ? t("hw.homeNew", { n: postedToday(hw.data.items, hw.data.today) })
        : t("hw.homeNone");
    const count = due.length ? t("hw.homeToDo", { n: due.length }) : null;
    hwRow = (
      <Row
        first={!attRow && !ttRow}
        icon="book"
        tint={c.warning}
        soft={c.warningSoft}
        title={t("hw.home")}
        line={line}
        label={[t("hw.home"), count, line].filter(Boolean).join(". ")}
        onPress={() => go("/homework")}
        right={count ? <Chip label={count} color={c.warning} /> : null}
      />
    );
  }

  let examRow: ReactNode = null;
  if (ex.data && ex.data.student.id === child.id) {
    const today = ex.data.today;
    const { upcoming, results, waiting } = splitExams(ex.data.exams, today);
    const tests = splitTests(ex.data.tests, today);
    // the next paper or class test, whichever comes first
    const paper = upcoming[0];
    const test = tests.upcoming[0];
    const byTest = Boolean(test && !(paper && paper.date <= test.date));
    const next = byTest ? test : paper;
    // the latest results out, an exam's or a class test's
    const exam = results[0];
    const testOut = tests.results[0];
    const latestTest = Boolean(testOut && !(exam && exam.result!.publishedAt > testOut.result!.publishedAt));
    const latest = latestTest ? testOut : exam;
    const fresh = latest && isFresh(latest.result!.publishedAt, today);
    const when = next ? countdown(next.date, today) : null;
    const nextLine =
      byTest && test
        ? t("tests.familyNext", { subject: test.subject, date: shortDay(test.date, locale) })
        : paper
          ? t("exams.homeNext", { subject: paper.subject, date: shortDay(paper.date, locale) })
          : null;
    const resultLine =
      latestTest && testOut?.result
        ? t("tests.familyResult", { subject: testOut.subject, name: testOut.name, mark: testMark(testOut.result, testOut.maxMarks) })
        : exam?.result
          ? t("exams.homeResult", { exam: exam.name, percent: exam.result.percent == null ? "–" : `${fmtMarks(Math.round(exam.result.percent * 10) / 10)}%` })
          : null;
    // a paper in the next three weeks, then fresh results, then results awaited, then the next paper, then the last results
    const pick = next && when && when.n <= 21 ? "next" : fresh ? "result" : waiting[0] ? "waiting" : next ? "next" : latest ? "result" : null;
    const line = pick === "next" ? nextLine : pick === "result" ? resultLine : pick === "waiting" ? t("exams.homeWaiting", { exam: waiting[0]!.name }) : null;
    const right =
      pick === "next" && when && when.n <= 21 ? (
        <Chip label={t(when.key, { n: when.n })} color={when.n <= 1 ? c.brand : c.mutedForeground} solid={when.n === 0} />
      ) : pick === "result" && latest?.result?.grade ? (
        <Chip label={latest.result.grade} color={latest.result.passed ? c.success : c.warning} />
      ) : null;
    if (line)
      examRow = (
        <Row
          first={!attRow && !ttRow && !hwRow}
          icon="ribbon"
          tint={c.success}
          soft={c.successSoft}
          title={t("exams.home")}
          line={line}
          label={[t("exams.home"), line].join(". ")}
          onPress={() => go("/exams")}
          right={right}
        />
      );
  }

  let feesRow: ReactNode = null;
  if (fe.data && fe.data.student.id === child.id) {
    const f = feesLine(fe.data);
    const line =
      f.kind === "overdue"
        ? t("fees.homeOverdue", { amount: rupees(f.amount) })
        : f.kind === "next"
          ? t("fees.homeNext", { amount: rupees(f.amount), date: shortDay(f.date, locale) })
          : f.kind === "paid"
            ? t("fees.homePaid")
            : null;
    if (line)
      feesRow = (
        <Row
          first={!attRow && !ttRow && !hwRow && !examRow}
          icon="wallet"
          tint={f.kind === "overdue" ? c.danger : c.brand}
          soft={f.kind === "overdue" ? c.dangerSoft : c.accent}
          title={t("fees.title")}
          line={line}
          label={[t("fees.title"), line].join(". ")}
          onPress={() => go("/fees")}
          right={
            f.kind === "overdue" ? (
              <Chip label={t("fees.overdue")} color={c.danger} />
            ) : f.kind === "paid" ? (
              <Ionicons name="checkmark-circle" size={20} color={c.success} />
            ) : null
          }
        />
      );
  }

  if (!attRow && !ttRow && !hwRow && !examRow && !feesRow) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("home.today")}</SectionLabel>
      <Box padded={false}>
        {attRow}
        {ttRow}
        {hwRow}
        {examRow}
        {feesRow}
      </Box>
    </View>
  );
}

/**
 * What a family still sees for a child who has left, until the school's
 * window closes: attendance, results and fees from their years here, and
 * the privacy page to ask for a copy. Nothing new (the timetable, the diary,
 * the calendar, requests).
 */
function PastRecords({ me, child }: { me: Me; child: MyChild }) {
  const t = useT();
  const { c } = useTheme();
  const parent = me.role.audience === "parent";
  const go = (path: "/attendance" | "/exams" | "/fees") => router.push(parent ? { pathname: path, params: { studentId: child.id } } : path);
  const rows: { key: string; icon: IconName; tint: string; soft: string; title: string; onPress: () => void }[] = [];
  if (me.modules.includes("attendance"))
    rows.push({ key: "att", icon: "calendar", tint: c.brand, soft: c.accent, title: t("left.attendance"), onPress: () => go("/attendance") });
  if (me.modules.includes("exams"))
    rows.push({ key: "exams", icon: "ribbon", tint: c.success, soft: c.successSoft, title: t("left.exams"), onPress: () => go("/exams") });
  if (me.modules.includes("fees"))
    rows.push({ key: "fees", icon: "wallet", tint: c.warning, soft: c.warningSoft, title: t("left.fees"), onPress: () => go("/fees") });
  if (parent)
    rows.push({ key: "privacy", icon: "shield-checkmark", tint: c.info, soft: c.infoSoft, title: t("left.privacy"), onPress: () => router.push("/privacy") });
  if (!rows.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("left.records")}</SectionLabel>
      <Box padded={false}>
        {rows.map(({ key, ...r }, i) => (
          <Row key={key} first={i === 0} {...r} label={r.title} />
        ))}
      </Box>
    </View>
  );
}

/* ------------------------------------------------------------- calendar */

/**
 * What is coming up on the school calendar in the next 30 days (holidays,
 * events, parent-teacher meetings, exams and tests), for a family's child or
 * the classes a teacher teaches; the calendar is a tap away.
 */
export function ComingUp({ me, child, pull }: { me: Me; child: MyChild | null; pull: number }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const kind = homeKind(me);
  const family = kind === "parent" || kind === "student";
  const parent = kind === "parent";
  const today = indiaDate();
  const range = { from: today, to: addDays(today, 30) };
  const staffSees = Boolean(me.permissions["calendar.view"] || me.permissions["calendar.manage"]);
  const path = family ? (child?.classLabel && !child.left ? "/my/calendar" : null) : staffSees ? "/calendar" : null;
  const q = useFetch<MyCalendar | CalendarView>(path, parent && child ? { ...range, studentId: child.id } : range);
  usePull(pull, q.refresh);
  if (!path || !q.data) return null;
  // another child's calendar while the picked one's loads
  if ("student" in q.data && child && q.data.student.id !== child.id) return null;
  const items = comingUp(q.data.items, today, 3);
  const open = () => router.push(parent && child ? { pathname: "/calendar", params: { studentId: child.id } } : "/calendar");

  return (
    <View style={{ gap: 10 }}>
      <SectionLabel right={<TextButton label={t("calendar.open")} onPress={open} />}>{t("calendar.comingUp")}</SectionLabel>
      <Box padded={false}>
        {items.length ? (
          items.map((i, n) => {
            const when = countdown(i.startsOn, today);
            const days =
              i.startsOn !== i.endsOn
                ? i.startsOn <= today
                  ? t("calendar.range", { from: t("exams.today"), to: shortDay(i.endsOn, locale) })
                  : t("calendar.range", { from: shortDay(i.startsOn, locale), to: shortDay(i.endsOn, locale) })
                : shortDay(i.startsOn, locale);
            const timed = i.kind === "event" || i.kind === "ptm" || Boolean(i.startsAt);
            const line = [days, timed ? timeWords(i, t, locale) : null].filter(Boolean).join(" · ");
            return (
              <Row
                key={i.key}
                first={n === 0}
                icon={KIND_ICON[i.kind]}
                tint={kindTint(c, i.kind)}
                soft={kindSoft(c, i.kind)}
                title={i.title}
                line={line}
                label={[i.title, line].join(". ")}
                onPress={open}
                right={when.n <= 1 && i.startsOn >= today ? <Chip label={t(when.key, { n: when.n })} color={c.brand} solid={when.n === 0} /> : null}
              />
            );
          })
        ) : (
          <Row first icon="calendar-outline" tint={c.mutedForeground} soft={c.muted} title={t("calendar.nothingSoon")} onPress={open} />
        )}
      </Box>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  rowIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  pill: { paddingHorizontal: 12, paddingVertical: 6 },
  period: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  big: { width: 72, height: 72, alignItems: "center", justifyContent: "center" },
});
