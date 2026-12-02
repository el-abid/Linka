import { AgentActivity } from "@/components/admin/AgentActivity";

export const metadata = { title: "Centre d’activité des agents · CasaMove" };

export default async function AgentActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  return (
    <AgentActivity
      initialId={
        id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
          ? id
          : ""
      }
    />
  );
}
