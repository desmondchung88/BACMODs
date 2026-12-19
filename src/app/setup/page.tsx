import { PlannerPage } from "@/components/auth/Access";
import type { Metadata } from "next";
import { SetupFrame } from "@/components/layout/AppFrame";
import SetupScreen from "@/components/layout/SetupScreen";

export const metadata: Metadata = { title: "Plan your BAC timetable | BACMODS" };

export const instant = false;

export default function SetupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <PlannerPage path="/setup" searchParams={searchParams}>
      <SetupFrame>
        <SetupScreen />
      </SetupFrame>
    </PlannerPage>
  );
}
