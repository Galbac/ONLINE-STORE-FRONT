import { LoginPage } from "@/widgets/login";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <LoginPage nextPath={typeof next === "string" ? next : undefined} />;
}
