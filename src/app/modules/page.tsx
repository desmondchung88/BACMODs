import { PlannerPage } from "@/components/auth/Access";
import AppFrame from "@/components/layout/AppFrame";
import ModulesScreen from "@/components/modules/ModulesScreen";

export const instant = false;

export default function ModulesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <PlannerPage path="/modules" searchParams={searchParams}>
      <AppFrame>
        <ModulesScreen />
      </AppFrame>
    </PlannerPage>
  );
}
