import { useLocalSearchParams } from "expo-router";
import { Timetable } from "../src/screens/timetable";

/** The week's timetable opened from a link (a child's, or a teacher's own): with a back button. */
export default function TimetableScreen() {
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  return <Timetable studentId={studentId} />;
}
