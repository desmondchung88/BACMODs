import AuthScreen from "@/components/auth/AuthScreen";

export const instant = false;

export default function ForgotPasswordPage() {
  return <AuthScreen step="forgot-password" />;
}
