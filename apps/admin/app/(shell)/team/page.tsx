import { Suspense } from "react";
import { TeamPage } from "@/components/team/team-page";

export const metadata = { title: "Team access" };

export default function Team() {
  return (
    <Suspense>
      <TeamPage />
    </Suspense>
  );
}
