import { notFound } from "next/navigation";
import { FleetOperationsReview } from "@/components/preview/FleetOperationsReview";
import { pageNavigationItems } from "@/lib/navigation";

export const dynamic = "force-dynamic";

export default async function OperationsPreviewPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { aba } = await searchParams;
  const initialSection = pageNavigationItems.some(item => item.href === aba && item.href !== "/admin/usuarios") ? aba as string : "/rotas";
  return <FleetOperationsReview key={initialSection} initialSection={initialSection} />;
}
