"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { SignOut } from "@/components/auth/PlannerSession";
import { useSetupDraft } from "@/components/layout/SetupDraft";
import ReplacePlanConfirm from "@/components/layout/ReplacePlanConfirm";
import BottomSheet from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import SelectField from "@/components/ui/SelectField";
import TextInput from "@/components/ui/TextInput";
import { useToast } from "@/components/ui/Toast";
import { OFFLINE_MESSAGE, useIsOnline } from "@/hooks/use-online";
import { usePlanActions, usePlanState } from "@/hooks/use-plan";
import { MOCK_TERM } from "@/lib/mock/dataset";
import { lookupMockShare } from "@/lib/mock/shares";
import type { Plan, SharePayload } from "@/lib/schemas/plan";
import { shareChangesPlan } from "@/lib/share";

const INTAKES = [
  { value: "AY25", label: "AY25" },
  { value: "AY26", label: "AY26" },
];
// Only terms with a published dataset are listed (design.md §7).
const TERMS = [{ value: MOCK_TERM.term, label: `${MOCK_TERM.term} · Upcoming` }];

const INVALID_CODE = "That code doesn't match a saved plan. Check it and try again.";

type SetupFormProps = {
  submitLabel: string;
  large?: boolean;
  shareInput?: string | null;
  onDone: (fromLink?: boolean) => void;
};

export function SetupPlaceholder() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <div className="h-10 rounded-control bg-page" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-10 rounded-control bg-page" />
        <div className="h-10 rounded-control bg-page" />
      </div>
      <div className="h-12 rounded-control bg-page" />
    </div>
  );
}

/** Mount form state only after the saved plan is known. */
export function SetupForm(props: SetupFormProps) {
  const { plan, loaded } = usePlanState();
  if (!loaded) return <SetupPlaceholder />;
  const key = props.shareInput == null ? JSON.stringify([plan.programme, plan.intake, plan.term]) : `share:${props.shareInput}`;
  return <SetupFields key={key} draftKey={key} plan={plan} {...props} />;
}

function SetupFields({ plan, draftKey, submitLabel, large, shareInput, onDone }: SetupFormProps & { plan: Plan; draftKey: string }) {
  const planActions = usePlanActions();
  function wouldReplaceSavedPlan(payload: SharePayload) {
    const saved = planActions.savedPlanFor(payload);
    return saved !== undefined && shareChangesPlan(saved, payload);
  }

  const toast = useToast();
  const online = useIsOnline();
  const codeId = useId();
  const { draft, setDraft } = useSetupDraft();
  const fields = draft?.key === draftKey ? draft : {
    key: draftKey, intake: plan.intake, code: shareInput ?? "",
    term: TERMS.find(({ value }) => value === plan.term)?.value ?? TERMS[0].value,
  };
  const { intake, term, code } = fields;
  const [linkedPlan] = useState(() => shareInput == null ? null : lookupMockShare(shareInput));
  const [codeError, setCodeError] = useState(shareInput != null && !linkedPlan ? INVALID_CODE : undefined);
  /** A share waiting for the student to agree to replace their saved plan. */
  const [pending, setPending] = useState<{ payload: SharePayload; fromLink: boolean } | null>(() =>
    linkedPlan && wouldReplaceSavedPlan(linkedPlan) ? { payload: linkedPlan, fromLink: true } : null,
  );
  /** A link loads straight away when there is nothing to overwrite. */
  const [autoImport] = useState(() => linkedPlan !== null && pending === null);
  const importedLink = useRef(false);
  const returnToCode = useRef(false);

  const loadShared = useCallback(async (payload: SharePayload, fromLink: boolean) => {
    await planActions.loadShared(payload);
    setDraft(null);
    toast("Plan loaded from share code");
    onDone(fromLink);
  }, [onDone, planActions, setDraft, toast]);

  useEffect(() => {
    if (!online || !autoImport || !linkedPlan || importedLink.current) return;
    importedLink.current = true;
    void loadShared(linkedPlan, true);
  }, [autoImport, linkedPlan, loadShared, online]);

  useEffect(() => {
    if (pending || !returnToCode.current) return;
    returnToCode.current = false;
    document.getElementById(codeId)?.focus();
  }, [codeId, pending]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await planActions.setSetup(intake, term);
    setDraft(null);
    onDone();
  }

  function importCode(e: React.FormEvent) {
    e.preventDefault();
    if (!online) return;
    const payload = lookupMockShare(code);
    if (!payload) {
      setCodeError(INVALID_CODE);
      return;
    }
    if (wouldReplaceSavedPlan(payload)) {
      setPending({ payload, fromLink: false });
      return;
    }
    void loadShared(payload, false);
  }

  function replacePlan() {
    if (!pending) return;
    setPending(null);
    void loadShared(pending.payload, pending.fromLink);
  }

  function keepPlan() {
    if (!pending) return;
    setPending(null);
    // A link's next stop is the planner; a typed code returns to its field.
    if (pending.fromLink) {
      setDraft(null);
      onDone(true);
    } else returnToCode.current = true;
  }

  if (pending && online) {
    const { intake: sharedIntake, term: sharedTerm } = pending.payload;
    return (
      <ReplacePlanConfirm planName={`${sharedIntake} · ${sharedTerm}`} onReplace={replacePlan} onKeep={keepPlan} />
    );
  }
  if (autoImport && online) return <SetupPlaceholder />;

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField
          label="Programme"
          disabled
          options={[{ value: "BAC", label: "BAC · Applied Computing" }]}
          value="BAC"
          onChange={() => {}}
          helper="More programmes coming soon"
        />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Intake" options={INTAKES} value={intake} onChange={(e) => setDraft({ ...fields, intake: e.target.value })} />
          <SelectField label="Trimester" options={TERMS} value={term} onChange={(e) => setDraft({ ...fields, term: e.target.value })} />
        </div>
        <p className="text-small text-fg-secondary">Switching keeps your current plan saved on this device.</p>
        <Button type="submit" size={large ? "large" : "default"} fullWidth>
          {submitLabel}
        </Button>
      </form>
      <form onSubmit={importCode} className="flex flex-col gap-3 border-t border-line pt-5">
        <TextInput
          id={codeId}
          label="Share code"
          placeholder="BACMODS-XXXXX"
          autoComplete="off"
          disabled={!online}
          value={code}
          onChange={(e) => {
            setDraft({ ...fields, code: e.target.value });
            setCodeError(undefined);
          }}
          error={online ? codeError : undefined}
          helper={online ? "Paste a code or link from a friend to load their plan." : OFFLINE_MESSAGE}
        />
        <Button
          type="submit"
          variant="secondary"
          fullWidth
          disabled={!online || code.trim() === ""}
          aria-describedby={online ? undefined : `${codeId}-note`}
        >
          Load plan
        </Button>
      </form>
    </div>
  );
}

export default function SetupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Your plan">
      {/* Mounted only while open so the fields start from the saved plan each time. */}
      {open ? (
        <SetupForm
          submitLabel="Update plan"
          onDone={onClose}
        />
      ) : null}
      <div className="mt-4 empty:hidden"><SignOut /></div>
    </BottomSheet>
  );
}
