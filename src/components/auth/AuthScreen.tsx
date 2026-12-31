import Link from "next/link";
import { redirect } from "next/navigation";
import { pageAccess } from "@/lib/supabase/server";
import { Unavailable } from "./Access";
import AuthForm, { type Step } from "./AuthForm";
import { SetupFrame } from "@/components/layout/AppFrame";
import Banner from "@/components/ui/Banner";
import Button, { buttonClasses } from "@/components/ui/Button";
import TextInput from "@/components/ui/TextInput";

const COPY = {
  "sign-in": {
    title: "Sign in",
    intro: "Use your SIT email and BACMODS password.",
    action: "Sign in",
    prompt: "New to BACMODS?",
    link: "Register",
    href: "/register",
  },
  register: {
    title: "Register",
    intro: "Create a BACMODS account with your SIT email.",
    action: "Create account",
    prompt: "Already registered?",
    link: "Sign in",
    href: "/",
  },
  "verify-email": {
    title: "Verify your email",
    intro: "After registering, enter the six-digit code from your SIT Outlook inbox.",
    action: "Verify email",
    prompt: null,
    link: "Back to registration",
    href: "/register",
  },
};

export default async function AuthScreen({ step, flow }: { step: Step; flow?: string }) {
  const access = await pageAccess();
  if (access.mode === "unavailable") return <Unavailable />;
  if (access.mode === "enabled") {
    if (access.account && step === "sign-in") redirect("/modules");
    return <SetupFrame homeHref="/"><AuthForm key={flow} step={step} flow={flow} siteKey={access.siteKey} /></SetupFrame>;
  }
  if (step === "forgot-password" || step === "reset-password") redirect("/");
  return <Preview step={step} />;
}

function Preview({ step }: { step: keyof typeof COPY }) {
  const { title, intro, action, prompt, link, href } = COPY[step];
  const isRegistering = step === "register";

  return (
    <SetupFrame homeHref="/">
      <div className="flex flex-col gap-5 rounded-sheet border border-line bg-card p-5 sm:p-8 lg:mt-8">
        <div className="flex flex-col gap-2">
          <h1 className="text-heading">{title}</h1>
          <p className="text-body text-fg-secondary">{intro}</p>
        </div>
        <Banner>Account access is coming soon.</Banner>
        <fieldset disabled className="flex min-w-0 flex-col gap-4">
          <legend className="sr-only">{title}</legend>
          {step === "verify-email" ? (
            <TextInput
              label="Verification code"
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
            />
          ) : (
            <>
              <TextInput
                label="SIT email"
                type="email"
                autoComplete="email"
                helper={isRegistering ? "Use an @sit.singaporetech.edu.sg email address." : undefined}
              />
              <TextInput
                label="Password"
                type="password"
                autoComplete={isRegistering ? "new-password" : "current-password"}
              />
            </>
          )}
          <Button size="large" fullWidth>{action}</Button>
        </fieldset>
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-body text-fg-secondary">
          {prompt && <span>{prompt}</span>}
          <Link href={href} className="focus-ring rounded-chip font-medium text-primary underline underline-offset-2">
            {link}
          </Link>
        </p>
        <div className="border-t border-line pt-4">
          <Link href="/setup" className={buttonClasses("secondary", "large", true)}>
            Open sample planner
          </Link>
        </div>
      </div>
    </SetupFrame>
  );
}
