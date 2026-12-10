import { appMetadata } from "@/server/pwa/metadata";

/** Every teacher app page (sign-in included) installs as the teacher app. */
export const generateMetadata = () => appMetadata("teacher");

export default function TeacherRoot({ children }: { children: React.ReactNode }) {
  return children;
}
