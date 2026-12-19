import { PlannerPage } from "@/components/auth/Access";
import AppFrame from "@/components/layout/AppFrame";
import ExportScreen from "@/components/export/ExportScreen";

export const instant = false;

export default function ExportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <PlannerPage path="/export" searchParams={searchParams}>
      <AppFrame>
        <ExportScreen />
      </AppFrame>
    </PlannerPage>
  );
}
