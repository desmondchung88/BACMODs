import { PlannerPage } from "@/components/auth/Access";
import AppFrame from "@/components/layout/AppFrame";
import TimetableScreen from "@/components/timetable/TimetableScreen";

export const instant = false;

export default function TimetablePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <PlannerPage path="/timetable" searchParams={searchParams}>
      <AppFrame>
        <TimetableScreen />
      </AppFrame>
    </PlannerPage>
  );
}
