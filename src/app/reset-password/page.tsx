import AuthScreen from "@/components/auth/AuthScreen";
import { redirect } from "next/navigation";
import { recoveryFlow } from "@/lib/auth/policy";

export const instant = false;

export default async function ResetPasswordPage({ searchParams }: {
  searchParams: Promise<{ flow?: string | string[] }>;
}) {
  const flow = recoveryFlow.safeParse((await searchParams).flow);
  if (!flow.success) redirect("/forgot-password?expired=1");
  return <AuthScreen step="reset-password" flow={flow.data} />;
}
