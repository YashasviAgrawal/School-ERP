import Ionicons from "@expo/vector-icons/Ionicons";
import { type FileLink, type MyExam, type MyExams, fmtMarks, subjectColor } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, Empty, SectionLabel, TextButton } from "../src/components/kit";
import { BackButton, Button, Note } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { clockLabel, dayParts, indiaDate, shortDay } from "../src/lib/format";
import { type Upcoming, byExam, countdown, resultsFirst, splitExams } from "../src/lib/marks";
import { openFetched } from "../src/lib/open-file";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

type Result = NonNullable<MyExam["result"]>;

const pct = (p: number) => `${fmtMarks(Math.round(p * 10) / 10)}%`;

/**
 * A child's exams (or a student's own): the papers still to come with their
 * syllabus, each exam's results subject by subject against the class, the
 * year so far, and the report card to download.
 */
export default function ExamsScreen() {
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  const t = useT();
  const { c } = useTheme();
  const q = useFetch<MyExams>("/my/exams", { studentId });
  const d = q.data;
  const split = d ? splitExams(d.exams, d.today) : null;
  // the latest results open, the earlier ones folded
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (e: MyExam, i: number) => open[e.id] ?? i === 0;

  const datesPart =
    d && split ? (
      <>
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
          <Box key={e.id}>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <View style={[styles.icon, { backgroundColor: c.infoSoft }]}>
                <Ionicons name="hourglass-outline" size={18} color={c.info} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{t("exams.waiting", { exam: e.name })}</Text>
                <Text style={[font.small, { color: c.mutedForeground }]}>{t("exams.waitingBody")}</Text>
              </View>
            </View>
          </Box>
        ))}
      </>
    ) : null;
  const resultsPart =
    d && split ? (
      <>
        {d.year ? <YearCard year={d.year} /> : null}

        {split.results.length > 0 ? (
          <View style={{ gap: 10 }}>
            <SectionLabel>{t("exams.results")}</SectionLabel>
            {split.results.map((e, i) => (
              <ResultCard key={e.id} e={e} r={e.result!} open={isOpen(e, i)} onToggle={() => setOpen((o) => ({ ...o, [e.id]: !isOpen(e, i) }))} />
            ))}
          </View>
        ) : null}
      </>
    ) : null;
  const first = d && split && resultsFirst(split, d.today) ? "results" : "dates";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={() => void q.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      >
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
            {t("exams.title")}
          </Text>
          {d ? (
            <Text style={[font.body, { color: c.mutedForeground }]}>
              {d.student.name}
              {d.student.section ? ` · ${d.student.section}` : ""}
            </Text>
          ) : null}
        </View>

        {q.error && !d ? (
          <View style={{ gap: 12 }}>
            <Note tone="danger">{q.error}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
          </View>
        ) : !d || !split ? (
          <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
        ) : split.upcoming.length + split.results.length + split.waiting.length === 0 ? (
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
      <View style={[styles.tile, { borderColor: c.border, backgroundColor: c.card, borderRadius: radius.md }]}>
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

function YearCard({ year }: { year: NonNullable<MyExams["year"]> }) {
  const t = useT();
  const { c, radius } = useTheme();
  return (
    <Box>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={[styles.big, { backgroundColor: c.accent, borderRadius: radius.xl }]}>
          <Text style={{ color: c.brand, fontSize: 20, fontWeight: "800" }}>{pct(year.percent)}</Text>
          {year.grade ? <Text style={{ color: c.brand, fontSize: 12, fontWeight: "700" }}>{year.grade}</Text> : null}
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
  const { c, radius } = useTheme();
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
        accessibilityLabel={[e.name, r.percent != null ? pct(r.percent) : null, r.grade, r.remark, open ? t("exams.hideSubjects") : t("exams.showSubjects")]
          .filter(Boolean)
          .join(". ")}
        onPress={onToggle}
        style={({ pressed }) => [styles.head, pressed && { backgroundColor: c.muted }]}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[font.heading, { color: c.foreground }]}>{e.name}</Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>
            {[
              `${fmtMarks(r.total)} / ${fmtMarks(r.max)}`,
              r.percent != null ? pct(r.percent) : null,
              t("exams.outOn", { date: shortDay(indiaDate(new Date(r.publishedAt)), locale) }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
            {r.remark ? <Chip label={r.remark} color={c.success} icon="sparkles" /> : null}
            {!r.passed ? <Chip label={t("exams.belowPass")} color={c.warning} icon="alert-circle" /> : null}
          </View>
        </View>
        {r.grade ? (
          <View style={[styles.grade, { backgroundColor: r.passed ? c.successSoft : c.warningSoft, borderRadius: radius.lg }]}>
            <Text style={{ color: r.passed ? c.success : c.warning, fontSize: 20, fontWeight: "800" }}>{r.grade}</Text>
          </View>
        ) : null}
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={c.mutedForeground} />
      </Pressable>

      {open ? (
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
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
        <View style={[styles.more, { borderTopColor: c.border }]}>
          <TextButton label={t("exams.showSubjects")} icon="chevron-down" onPress={onToggle} />
        </View>
      )}
    </Box>
  );
}

function SubjectLine({ s, first }: { s: Result["subjects"][number]; first: boolean }) {
  const t = useT();
  const { c, radius } = useTheme();
  const color = subjectColor(s.subject.name);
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
        <Text style={[font.body, { color: c.foreground, fontWeight: "600", flex: 1 }]}>{s.subject.name}</Text>
        <Text style={[font.body, { color: !s.passed && !s.flag ? c.warning : c.foreground, fontWeight: "700" }]}>
          {shown}
          <Text style={{ color: c.mutedForeground, fontWeight: "500" }}>{` / ${fmtMarks(s.max)}`}</Text>
        </Text>
        {s.grade ? (
          <View style={[styles.subGrade, { backgroundColor: c.muted, borderRadius: radius.sm }]}>
            <Text style={{ color: c.foreground, fontWeight: "700", fontSize: 12 }}>{s.grade}</Text>
          </View>
        ) : null}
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
  page: { flexGrow: 1, padding: 20, gap: 22, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  paper: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  tile: { width: 46, height: 48, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  big: { width: 76, height: 76, alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  grade: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  subject: { paddingHorizontal: 14, paddingVertical: 11, gap: 7 },
  subGrade: { paddingHorizontal: 7, paddingVertical: 2, minWidth: 30, alignItems: "center" },
  track: { height: 6, borderRadius: 3, overflow: "visible" },
  fill: { height: 6, borderRadius: 3 },
  avg: { position: "absolute", top: -3, width: 2, height: 12, borderRadius: 1, marginLeft: -1 },
  legend: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  legendTick: { width: 2, height: 12, borderRadius: 1 },
  cardRow: { padding: 14, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  more: { paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
