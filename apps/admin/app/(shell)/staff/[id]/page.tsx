import { StaffProfile } from "@/components/staff/staff-profile";

export const metadata = { title: "Staff" };

export default async function StaffMember({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StaffProfile id={id} />;
}
