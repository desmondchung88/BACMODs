import { redirect } from "next/navigation";
import { destination } from "@/lib/auth/policy";
import { pageAccess } from "@/lib/supabase/server";
import Banner from "@/components/ui/Banner";
import PlannerSession from "./PlannerSession";
import { SetupDraftProvider } from "@/components/layout/SetupDraft";

export function Unavailable() {
  return <main className="mx-auto max-w-120 p-4">
    <Banner variant="error">Account access is unavailable. Try again later.</Banner>
  </main>;
}

type Props = {
  path: "/setup" | "/modules" | "/export" | "/timetable";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  children: React.ReactNode;
};

export async function PlannerPage({ path, searchParams, children }: Props) {
  const access = await pageAccess();
  if (access.mode === "unavailable") return <Unavailable />;
  let target: string = path;
  if (access.mode === "enabled") {
    const { next, share, from } = await searchParams;
    // Carry the bookmark hint, never arbitrary query values such as tokens.
    const requested = path !== "/setup" && from === "bookmark" ? path + "?from=bookmark" : path;
    target = destination(requested, typeof share === "string" ? share : undefined,
      typeof next === "string" ? next : undefined);
    if (!access.account) redirect("/?returnTo=" + encodeURIComponent(target));
    if (path !== "/setup" && target.startsWith("/setup?")) redirect(target);
  }
  const account = access.mode === "sample" ? null : access.account;
  return (
    <SetupDraftProvider key={JSON.stringify([account, target])}>
      <PlannerSession account={account} target={target}>{children}</PlannerSession>
    </SetupDraftProvider>
  );
}
