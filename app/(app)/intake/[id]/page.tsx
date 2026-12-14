import { redirect } from "next/navigation";

/** The link in a repair request alert: the queue, with that request open. */
export default async function IntakeRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/intake?request=${encodeURIComponent(id)}`);
}
