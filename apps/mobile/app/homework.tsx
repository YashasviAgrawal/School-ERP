import { useLocalSearchParams } from "expo-router";
import { Diary } from "../src/screens/diary";

/** A child's diary opened from a link (Home's Diary card, a push): with a back button. */
export default function DiaryScreen() {
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  return <Diary studentId={studentId} />;
}
