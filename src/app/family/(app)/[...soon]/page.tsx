import { ComingSoon } from "@/components/mobile/coming-soon";

export default async function SoonPage({ params }: { params: Promise<{ soon: string[] }> }) {
  return <ComingSoon surface="family" slug={(await params).soon} />;
}
