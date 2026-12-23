import Ionicons from "@expo/vector-icons/Ionicons";
import { formatPhone, type MyPhotoConfirm, type StaffDetail } from "@erp/contracts";
import { Redirect } from "expo-router";
import { type ReactNode, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Box, Loading, SectionLabel, TextButton } from "../src/components/kit";
import { Avatar, BackButton, Button, Field, Note, RolePill, Screen } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { fullDate } from "../src/lib/format";
import { useSession } from "../src/lib/session";
import { pickPhoto, uploadFile } from "../src/lib/upload";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX = 5 * 1024 * 1024;

/**
 * A member of staff's own profile, as the design lists it: employee number,
 * name, photo, contact, qualifications, joining date and this year's classes.
 * They change their photo and address here; the office changes the rest
 * (and the mobile and email they sign in with, at every school they use).
 */
export default function ProfileScreen() {
  const { me } = useSession();
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const staff = me?.role.audience === "staff";
  const q = useFetch<StaffDetail>(staff ? "/my/profile" : null);
  const p = q.data;
  const [busy, setBusy] = useState<"photo" | "address" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);

  if (me && !staff) return <Redirect href="/home" />;
  if (!p)
    return (
      <Screen>
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        {q.error ? (
          <>
            <Note tone="danger">{q.error}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
          </>
        ) : (
          <Loading />
        )}
      </Screen>
    );

  async function changePhoto() {
    setError(null);
    setDone(null);
    const f = await pickPhoto();
    if (!f) return;
    if (!PHOTO_TYPES.includes(f.contentType) || f.size > PHOTO_MAX) return setError(t("profile.photoBad"));
    setBusy("photo");
    try {
      const file = await uploadFile("staff-photo", f, "/my/profile/photo/upload");
      q.setData(await api.put<StaffDetail>("/my/profile/photo", file as MyPhotoConfirm));
      setDone(t("profile.photoSaved"));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function saveAddress() {
    if (address === null) return;
    setError(null);
    setDone(null);
    setBusy("address");
    try {
      q.setData(await api.patch<StaffDetail>("/my/profile", { address }));
      setAddress(null);
      setDone(t("profile.addressSaved"));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const work: [string, string | null][] = [
    [t("profile.employeeNo"), p.employeeNo],
    [t("profile.designation"), p.designation],
    [t("profile.department"), p.department],
    [t("profile.joined"), p.joinedOn ? fullDate(p.joinedOn, locale) : null],
    [t("profile.qualification"), p.qualification],
  ];
  const shown = work.filter((r): r is [string, string] => Boolean(r[1]));

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
        {t("profile.title")}
      </Text>

      <Box>
        <View style={{ alignItems: "center", gap: 10 }}>
          <Avatar name={p.name} color={p.role.color} size={96} src={p.photoUrl} />
          <View style={{ alignItems: "center", gap: 4 }}>
            <Text style={[font.heading, { color: c.foreground, fontSize: 20 }]}>{p.name}</Text>
            {p.designation || p.department ? (
              <Text style={[font.small, { color: c.mutedForeground }]}>{[p.designation, p.department].filter(Boolean).join(" · ")}</Text>
            ) : null}
            <RolePill name={p.role.name} color={p.role.color} />
          </View>
          <View style={{ alignSelf: "stretch" }}>
            <Button
              label={p.photoUrl ? t("profile.changePhoto") : t("profile.addPhoto")}
              icon="camera-outline"
              variant="secondary"
              busy={busy === "photo"}
              disabled={!!busy}
              onPress={() => void changePhoto()}
            />
          </View>
        </View>
      </Box>

      {done ? <Note tone="success">{done}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}

      {shown.length ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{t("profile.work")}</SectionLabel>
          <Box padded={false}>
            {shown.map(([label, value], i) => (
              <Fact key={label} label={label} first={i === 0}>
                {value}
              </Fact>
            ))}
          </Box>
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        <SectionLabel>{t("profile.thisYear")}</SectionLabel>
        <Box padded={false}>
          {p.classes.length ? (
            p.classes.map((k, i) => (
              <View
                key={`${k.sectionId}:${k.kind}:${k.subject ?? ""}`}
                style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
              >
                <Ionicons name={k.kind === "class_teacher" ? "people-outline" : "book-outline"} size={18} color={c.brand} />
                <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{k.label}</Text>
                <Text style={[font.small, { color: c.mutedForeground }]}>{k.kind === "class_teacher" ? t("profile.classTeacher") : k.subject}</Text>
              </View>
            ))
          ) : (
            <Text style={[font.body, styles.row, { color: c.mutedForeground }]}>{t("profile.noClasses")}</Text>
          )}
        </Box>
      </View>

      <View style={{ gap: 10 }}>
        <SectionLabel>{t("profile.contact")}</SectionLabel>
        <Box padded={false}>
          {p.phone ? (
            <Fact label={t("profile.mobile")} first>
              {`+91 ${formatPhone(p.phone)}`}
            </Fact>
          ) : null}
          {p.email ? (
            <Fact label={t("profile.email")} first={!p.phone}>
              {p.email}
            </Fact>
          ) : null}
          <View style={[styles.fact, (p.phone || p.email) && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
            {address === null ? (
              <>
                <Text style={[font.small, styles.label, { color: c.mutedForeground }]}>{t("profile.address")}</Text>
                <Text style={[font.body, { color: p.address ? c.foreground : c.mutedForeground, flex: 1 }]}>{p.address ?? t("profile.noAddress")}</Text>
                <TextButton label={t("profile.editAddress")} icon="create-outline" onPress={() => setAddress(p.address ?? "")} />
              </>
            ) : (
              <View style={{ flex: 1, gap: 10 }}>
                <Field
                  label={t("profile.address")}
                  value={address}
                  onChangeText={setAddress}
                  multiline
                  maxLength={300}
                  autoFocus
                  style={{ minHeight: 72, textAlignVertical: "top" }}
                />
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Button label={t("common.cancel")} variant="secondary" disabled={busy === "address"} onPress={() => setAddress(null)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label={t("common.save")} icon="checkmark" busy={busy === "address"} onPress={() => void saveAddress()} />
                  </View>
                </View>
              </View>
            )}
          </View>
        </Box>
      </View>

      <Note tone="info">{t("profile.officeNote")}</Note>
    </Screen>
  );
}

function Fact({ label, first, children }: { label: string; first?: boolean; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={[styles.fact, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
      <Text style={[font.small, styles.label, { color: c.mutedForeground }]}>{label}</Text>
      <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fact: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  label: { width: 110, paddingTop: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
});
