import type { Metadata } from "next";
import { SetupFrame } from "@/components/layout/AppFrame";
import SetupScreen from "@/components/layout/SetupScreen";

export const metadata: Metadata = { title: "Plan your BAC timetable | BACMODS" };

export default function SetupPage() {
  return (
    <SetupFrame>
      <SetupScreen />
    </SetupFrame>
  );
}
