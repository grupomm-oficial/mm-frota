import { notFound } from "next/navigation";
import { DesignReview } from "@/components/preview/DesignReview";

export const dynamic = "force-dynamic";

export default function DesignPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <DesignReview />;
}
