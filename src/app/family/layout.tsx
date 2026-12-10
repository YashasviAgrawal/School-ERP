import { appMetadata } from "@/server/pwa/metadata";

/** Every parent app page installs as the parent app; a school's own login and app pages name that school instead. */
export const generateMetadata = () => appMetadata("family");

export default function FamilyRoot({ children }: { children: React.ReactNode }) {
  return children;
}
