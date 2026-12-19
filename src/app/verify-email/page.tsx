import type { Metadata } from "next";
import AuthScreen from "@/components/auth/AuthScreen";

export const metadata: Metadata = { title: "Verify your email | BACMODS" };

export const instant = false;

export default function VerifyEmailPage() {
  return <AuthScreen step="verify-email" />;
}
