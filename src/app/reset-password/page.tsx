import AuthScreen from "@/components/auth/AuthScreen";

export const instant = false;

export default function ResetPasswordPage() {
  return <AuthScreen step="reset-password" />;
}
