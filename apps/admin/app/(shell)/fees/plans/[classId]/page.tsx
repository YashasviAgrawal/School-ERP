import { PlanPage } from "@/components/fees/plan-page";

export const metadata = { title: "Fee plan" };

export default async function FeePlan({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  return <PlanPage classId={classId} />;
}
