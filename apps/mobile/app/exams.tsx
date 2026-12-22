import { useLocalSearchParams } from "expo-router";
import { Results } from "../src/screens/results";

/** A child's exams and results opened from a link (Home, the calendar, a push): with a back button. */
export default function ExamsScreen() {
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  return <Results studentId={studentId} />;
}
