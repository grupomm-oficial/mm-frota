import { notFound } from "next/navigation";
import { FleetOperationsReview } from "@/components/preview/FleetOperationsReview";

export const dynamic = "force-dynamic";

export default function OperationsPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <FleetOperationsReview />;
}
