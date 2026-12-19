import type { Metadata } from "next";
import AuthScreen from "@/components/auth/AuthScreen";

export const metadata: Metadata = { title: "Sign in | BACMODS" };

export const instant = false;

export default function SignInPage() {
  return <AuthScreen step="sign-in" />;
}
