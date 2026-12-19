import type { Metadata } from "next";
import AuthScreen from "@/components/auth/AuthScreen";

export const metadata: Metadata = { title: "Register | BACMODS" };

export const instant = false;

export default function RegisterPage() {
  return <AuthScreen step="register" />;
}
