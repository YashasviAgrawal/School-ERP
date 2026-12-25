import Ionicons from "@expo/vector-icons/Ionicons";
import { type FileLink, type MyExam, type MyExams, type MyTest, fmtMarks, subjectColor } from "@erp/contracts";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { OfflineBar } from "../components/offline-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, Empty, SectionLabel, TextButton } from "../components/kit";
import { FamilyHeader, NoChild, useShownChild } from "../components/family-header";
import { HelpButton } from "../components/tour";
import { BackButton, Button, Note } from "../components/ui";
import { LeftNote, PastYearNote, YearPicker } from "../components/year-picker";
import { useLocale, useT } from "../i18n";
import { api, errorMessage } from "../lib/api";
import { useFamilyYear } from "../lib/children";
import { clockLabel, dayParts, firstName, indiaDate, shortDay } from "../lib/format";
import { type Upcoming, byExam, countdown, resultsFirst, splitExams, splitTests, testMark } from "../lib/marks";
import { openFetched } from "../lib/open-file";
import { useSession } from "../lib/session";
import { useFetch } from "../lib/use-fetch";
import { font, useTheme } from "../theme";

type Result = NonNullable<MyExam["result"]>;

const pct = (p: number) => `${fmtMarks(Math.round(p * 10) / 10)}%`;

/**
 * A child's exams (or a student's own): the papers still to come with their
 * syllabus, each exam's results subject by subject against the class, the
 * year so far, and the report card to download.
 */
/**
 * A child's exams and results: what's coming, then the published results and
 * report cards. A tab for families (the child picked on Home), or opened for
 * one child from a link.
 */
export function Results({ studentId: linked, tab = false }: { studentId?: string; tab?: boolean }) {
  const t = useT();
  const { c } = useTheme();
  const { me } = useSession();
  // the child on screen: the one a link names, then the one picked in the switcher
  const { kids, child, studentId, ready } = useShownChild(linked);
  // the year on screen: this one, or a past one from the picker
  const fy = useFamilyYear(me?.membershipId ?? null, child?.id);
  const q = useFetch<MyExams>(ready ? "/my/exams" : null, { studentId, year: fy.year ?? undefined });
  const d = q.data && fy.isShown(q.data.session) ? q.data : null;
  const split = d ? splitExams(d.exams, d.today) : null;
  const tests = d ? splitTests(d.tests, d.today) : null;
  // the latest results open, the earlier ones folded
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (e: MyExam, i: number) => open[e.id] ?? i === 0;

  const testsSoon =
    d && tests && tests.upcoming.length > 0 ? (
      <View style={{ gap: 10 }}>
        <SectionLabel>{t("tests.familyUpcoming")}</SectionLabel>
        <Box padded={false}>
          {tests.upcoming.map((x, i) => (
            <TestRow key={x.id} x={x} today={d.today} first={i === 0} />
          ))}
        </Box>
      </View>
    ) : null;
  const testsFirst = Boolean(tests?.upcoming[0] && !(split?.upcoming[0] && split.upcoming[0].date < tests.upcoming[0].date));
  const testMarks =
    tests && tests.results.length + tests.waiting.length > 0 ? (
      <View style={{ gap: 10 }}>
        <SectionLabel>{t("tests.familyMarks")}</SectionLabel>
        <Box padded={false}>
          {tests.waiting.map((x, i) => (
            <TestWaiting key={x.id} x={x} first={i === 0} />
          ))}
          {tests.results.map((x, i) => (
            <TestResult key={x.id} x={x} first={tests.waiting.length + i === 0} />
          ))}
        </Box>
      </View>
    ) : null;
  // a class test's marks newer than the latest exam results go above them
  const testMarksFirst = Boolean(tests?.results[0] && !(split?.results[0] && split.results[0].result!.publishedAt > tests.results[0].result!.publishedAt));

  const datesPart =
    d && split ? (
      <>
        {testsFirst ? testsSoon : null}
        {byExam(split.upcoming).map((g) => (
          <View key={g.exam} style={{ gap: 10 }}>
            <SectionLabel right={<StartsChip date={g.papers[0]!.date} today={d.today} />}>{`${g.exam} · ${t("exams.upcoming")}`}</SectionLabel>
            {g.syllabus ? <Text style={[font.small, { color: c.mutedForeground }]}>{`${t("marks.syllabus")}: ${g.syllabus}`}</Text> : null}
            <Box padded={false}>
              {g.papers.map((p, i) => (
                <PaperRow key={`${p.subject}${p.date}`} p={p} today={d.today} first={i === 0} common={Boolean(g.syllabus)} />
              ))}
            </Box>
          </View>
        ))}
        {split.waiting.map((e) => (
          <Box key={e.id} style={{ gap: 3 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{t("exams.waiting", { exam: e.name })}</Text>
            <Text style={[font.small, { color: c.mutedForeground }]}>{t("exams.waitingBody")}</Text>
          </Box>
        ))}
        {testsFirst ? null : testsSoon}
      </>
    ) : null;
  const resultsPart =
    d && split ? (
      <>
        {d.year ? <YearCard year={d.year} /> : null}
        {testMarksFirst ? testMarks : null}

        {split.results.length > 0 ? (
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("exams.results")}</SectionLabel>
            {split.results.map((e, i) => (
              <ResultCard key={e.id} e={e} r={e.result!} open={isOpen(e, i)} onToggle={() => setOpen((o) => ({ ...o, [e.id]: !isOpen(e, i) }))} />
            ))}
          </View>
        ) : null}
        {testMarksFirst ? null : testMarks}
      </>
    ) : null;
  const first = d && split && tests && resultsFirst(split, d.today, tests) ? "results" : "dates";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={() => void q.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      >
        <OfflineBar />
        {tab ? null : (
          <View style={{ flexDirection: "row" }}>
            <BackButton />
          </View>
        )}
        <FamilyHeader kids={kids} child={child} right={<HelpButton topic="results" />} />
        <YearPicker years={fy.years} value={fy.year} onChange={fy.setYear} />
        {fy.year ? <PastYearNote name={fy.child ? firstName(fy.child.name) : ""} /> : <LeftNote child={fy.child} />}

        <NoChild kids={kids} />
        {!ready ? null : q.error && !d ? (
          <View style={{ gap: 12 }}>
            <Note tone="danger">{q.error}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
          </View>
        ) : !d || !split || !tests ? (
          <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
        ) : split.upcoming.length + split.results.length + split.waiting.length + d.tests.length === 0 ? (
          <Box>
            <Empty icon="calendar-outline" title={t("exams.none")} body={t("exams.noneBody")} />
          </Box>
        ) : (
          <>
            {first === "results" ? (
              <>
                {resultsPart}
                {datesPart}
              </>
            ) : (
              <>
                {datesPart}
                {resultsPart}
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** How soon an exam starts, beside its name. */
function StartsChip({ date, today }: { date: string; today: string }) {
  const t = useT();
  const { c } = useTheme();
  const when = countdown(date, today);
  return <Chip label={t(when.key, { n: when.n })} color={when.n <= 1 ? c.brand : c.mutedForeground} icon="time-outline" />;
}

function PaperRow({ p, today, first, common }: { p: Upcoming; today: string; first: boolean; common: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const tile = dayParts(p.date, locale);
  const when = countdown(p.date, today);
  const time = p.startsAt
    ? p.endsAt
      ? t("exams.time", { from: clockLabel(p.startsAt, locale), to: clockLabel(p.endsAt, locale) })
      : clockLabel(p.startsAt, locale)
    : null;
  const line = [tile.weekday, time, t("marks.outOf", { n: fmtMarks(p.maxMarks) })].filter(Boolean).join(" · ");
  const near = when.n <= 1;
  return (
    <View
      accessible
      accessibilityLabel={[p.subject, shortDay(p.date, locale), line, near ? t(when.key, { n: when.n }) : null].filter(Boolean).join(". ")}
      style={[styles.paper, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, near && { backgroundColor: c.accent }]}
    >
      <View style={[styles.tile, { backgroundColor: c.muted, borderRadius: radius.md }]}>
        <Text style={{ color: c.foreground, fontSize: 18, fontWeight: "800", lineHeight: 21 }}>{tile.day}</Text>
        <Text style={{ color: c.mutedForeground, fontSize: 11, fontWeight: "700", textTransform: "uppercase" }}>{tile.month}</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: subjectColor(p.subject) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{p.subject}</Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text>
        {!common && p.syllabus ? (
          <Text numberOfLines={2} style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>
            {p.syllabus}
          </Text>
        ) : null}
      </View>
      {near ? <Chip label={t(when.key, { n: when.n })} color={c.brand} solid={when.n === 0} /> : null}
    </View>
  );
}

/** A class test still to come: its day, subject and name, marks and what it covers. */
function TestRow({ x, today, first }: { x: MyTest; today: string; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const tile = dayParts(x.date, locale);
  const when = countdown(x.date, today);
  const near = when.n <= 1;
  const line = [x.name, tile.weekday, t("marks.outOf", { n: fmtMarks(x.maxMarks) })].join(" · ");
  return (
    <View
      accessible
      accessibilityLabel={[`${x.subject} ${t("cal.test")}`, shortDay(x.date, locale), line, x.syllabus, t(when.key, { n: when.n })].filter(Boolean).join(". ")}
      style={[styles.paper, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, near && { backgroundColor: c.accent }]}
    >
      <View style={[styles.tile, { backgroundColor: c.muted, borderRadius: radius.md }]}>
        <Text style={{ color: c.foreground, fontSize: 18, fontWeight: "800", lineHeight: 21 }}>{tile.day}</Text>
        <Text style={{ color: c.mutedForeground, fontSize: 11, fontWeight: "700", textTransform: "uppercase" }}>{tile.month}</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: subjectColor(x.subject) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.testTitle}>
          <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{x.subject}</Text>
          {near ? <Chip label={t(when.key, { n: when.n })} color={c.brand} solid={when.n === 0} /> : null}
        </View>
        <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text>
        {x.syllabus ? (
          <Text numberOfLines={2} style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>
            {x.syllabus}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** A class test written, its marks not out yet. */
function TestWaiting({ x, first }: { x: MyTest; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const line = [x.name, shortDay(x.date, locale)].join(" · ");
  return (
    <View
      accessible
      accessibilityLabel={[`${x.subject} ${t("cal.test")}`, line, t("tests.familyWaiting")].join(". ")}
      style={[styles.subject, styles.testHead, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
    >
      <View style={[styles.bar, { backgroundColor: subjectColor(x.subject) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{x.subject}</Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text>
      </View>
      <Chip label={t("tests.familyWaiting")} color={c.mutedForeground} icon="hourglass-outline" />
    </View>
  );
}

/** A class test's mark against the class: the child's marks, a bar with the class average on it, the highest. */
function TestResult({ x, first }: { x: MyTest; first: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { c, radius } = useTheme();
  const r = x.result!;
  const shown = testMark(r, x.maxMarks);
  const fill = r.percent == null ? 0 : Math.max(0, Math.min(100, r.percent));
  const avg = r.classAverage == null ? null : Math.max(0, Math.min(100, (r.classAverage / x.maxMarks) * 100));
  const below = !r.passed && !r.flag;
  const facts = [
    r.flag === "absent" ? t("marks.absent") : r.flag === "exempt" ? t("marks.exempt") : null,
    r.classAverage != null ? t("exams.classAvg", { n: fmtMarks(r.classAverage) }) : null,
    r.highest != null ? t("exams.highest", { n: fmtMarks(r.highest) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const line = [x.name, shortDay(x.date, locale)].join(" · ");
  return (
    <View
      accessible
      accessibilityLabel={[`${x.subject} ${t("cal.test")}`, line, shown, r.grade, below ? t("exams.belowPass") : null, facts].filter(Boolean).join(". ")}
      style={[styles.subject, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
    >
      <View style={styles.testHead}>
        <View style={[styles.bar, { backgroundColor: subjectColor(x.subject) }]} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{x.subject}</Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{line}</Text>
        </View>
        <Text style={[font.body, { color: below ? c.warning : c.foreground, fontWeight: "700" }]}>{shown}</Text>
        {r.grade ? (
          <View style={[styles.subGrade, { backgroundColor: c.muted, borderRadius: radius.sm }]}>
            <Text style={{ color: c.foreground, fontWeight: "700", fontSize: 12 }}>{r.grade}</Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.track, { backgroundColor: c.muted }]}>
        <View style={[styles.fill, { width: `${fill}%`, backgroundColor: subjectColor(x.subject) }]} />
        {avg != null ? <View style={[styles.avg, { left: `${avg}%`, backgroundColor: c.foreground }]} /> : null}
      </View>
      {facts ? <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{facts}</Text> : null}
    </View>
  );
}

function YearCard({ year }: { year: NonNullable<MyExams["year"]> }) {
  const t = useT();
  const { c, radius } = useTheme();
  return (
    <Box>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={[styles.big, { backgroundColor: c.brandSoft, borderRadius: radius.lg }]}>
          <Text style={{ color: c.foreground, fontSize: 18, fontWeight: "700", letterSpacing: -0.4 }}>{pct(year.percent)}</Text>
          {year.grade ? <Text style={{ color: c.foreground, fontSize: 12, fontWeight: "600" }}>{year.grade}</Text> : null}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[font.heading, { color: c.foreground }]}>{t("exams.year")}</Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>
            {year.exams.map((x) => t("exams.yearPart", { exam: x.name, weight: x.weight, percent: pct(x.percent) })).join(" · ")}
          </Text>
        </View>
      </View>
    </Box>
  );
}

function ResultCard({ e, r, open, onToggle }: { e: MyExam; r: Result; open: boolean; onToggle: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = e.reportCard;

  async function download() {
    if (!card) return;
    setBusy(true);
    setError(null);
    try {
      await openFetched(async () => (await api.get<FileLink>(`/my/report-cards/${card.id}`)).url);
    } catch (x) {
      setError(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box padded={false}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={[
          e.name,
          t("exams.ofMax", { n: fmtMarks(r.total), of: fmtMarks(r.max) }),
          r.percent != null ? pct(r.percent) : null,
          r.grade,
          r.remark,
          open ? t("exams.hideSubjects") : t("exams.showSubjects"),
        ]
          .filter(Boolean)
          .join(". ")}
        onPress={onToggle}
        style={({ pressed }) => [styles.head, { opacity: pressed ? 0.75 : 1 }]}
      >
        <View style={styles.headTop}>
          <Text style={[font.section, { color: c.foreground, flex: 1 }]}>{e.name}</Text>
          <Text style={[font.small, { color: c.mutedForeground, fontVariant: ["tabular-nums"] }]}>
            {t("exams.ofMax", { n: fmtMarks(r.total), of: fmtMarks(r.max) })}
          </Text>
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={c.mutedForeground} />
        </View>
        <Text style={[font.small, { color: c.mutedForeground }]}>
          {[r.percent != null ? pct(r.percent) : null, r.grade, t("exams.outOn", { date: shortDay(indiaDate(new Date(r.publishedAt)), locale) })]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {r.remark || !r.passed ? (
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
            {r.remark ? <Chip label={r.remark} color={c.success} /> : null}
            {!r.passed ? <Chip label={t("exams.belowPass")} color={c.warning} icon="alert-circle" /> : null}
          </View>
        ) : null}
      </Pressable>

      {open ? (
        <View>
          <View style={styles.legend} importantForAccessibility="no-hide-descendants" aria-hidden>
            <View style={[styles.legendTick, { backgroundColor: c.foreground }]} />
            <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{t("exams.avgLegend")}</Text>
          </View>
          {r.subjects.map((s, i) => (
            <SubjectLine key={s.subject.id} s={s} first={i === 0} />
          ))}
          {card ? (
            <View style={[styles.cardRow, { borderTopColor: c.border }]}>
              {card.status === "ready" ? (
                <Button label={t("exams.download")} icon="document-text-outline" variant="secondary" busy={busy} onPress={() => void download()} />
              ) : card.status === "queued" ? (
                <Note tone="info">{t("exams.cardMaking")}</Note>
              ) : null}
              {error ? <Note tone="danger">{error}</Note> : null}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.more}>
          <TextButton label={t("exams.showSubjects")} icon="chevron-down" onPress={onToggle} />
        </View>
      )}
    </Box>
  );
}

function SubjectLine({ s, first }: { s: Result["subjects"][number]; first: boolean }) {
  const t = useT();
  const { c } = useTheme();
  const below = !s.passed && !s.flag;
  const color = below ? c.warning : c.brandFill;
  const shown = s.flag === "absent" ? "AB" : s.flag === "exempt" ? "EX" : s.value == null ? "–" : fmtMarks(s.value);
  const fill = s.percent == null ? 0 : Math.max(0, Math.min(100, s.percent));
  const avg = s.classAverage == null ? null : Math.max(0, Math.min(100, (s.classAverage / s.max) * 100));
  const facts = [
    s.flag === "absent" ? t("marks.absent") : s.flag === "exempt" ? t("marks.exempt") : null,
    s.classAverage != null ? t("exams.classAvg", { n: fmtMarks(s.classAverage) }) : null,
    s.highest != null ? t("exams.highest", { n: fmtMarks(s.highest) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View
      accessible
      accessibilityLabel={[s.subject.name, `${shown} / ${fmtMarks(s.max)}`, s.grade, !s.passed && !s.flag ? t("exams.belowPass") : null, facts]
        .filter(Boolean)
        .join(". ")}
      style={[styles.subject, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{s.subject.name}</Text>
        {s.grade ? <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600" }]}>{s.grade}</Text> : null}
        <Text style={[font.mono, { color: below ? c.warning : c.foreground, fontSize: 13.5, fontWeight: "600" }]}>{`${shown} / ${fmtMarks(s.max)}`}</Text>
      </View>
      <View style={[styles.track, { backgroundColor: c.muted }]}>
        <View style={[styles.fill, { width: `${fill}%`, backgroundColor: color }]} />
        {avg != null ? <View style={[styles.avg, { left: `${avg}%`, backgroundColor: c.foreground }]} /> : null}
      </View>
      {facts ? <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>{facts}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 16, paddingTop: 12, gap: 16, maxWidth: 520, width: "100%", alignSelf: "center", paddingBottom: 32 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  paper: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  tile: { width: 46, height: 48, alignItems: "center", justifyContent: "center" },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  big: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6, gap: 2 },
  headTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  subject: { paddingHorizontal: 16, paddingVertical: 11, gap: 8 },
  subGrade: { paddingHorizontal: 7, paddingVertical: 2, minWidth: 30, alignItems: "center" },
  track: { height: 8, borderRadius: 4, overflow: "visible" },
  fill: { height: 8, borderRadius: 4 },
  avg: { position: "absolute", top: -3, width: 2, height: 14, borderRadius: 1, marginLeft: -1 },
  legend: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2 },
  legendTick: { width: 2, height: 12, borderRadius: 1 },
  cardRow: { padding: 14, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  more: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 14 },
  testHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  testTitle: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 8, rowGap: 4 },
});
