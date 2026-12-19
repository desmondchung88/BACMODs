"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

type Draft = { key: string; intake: string; term: string; code: string };
const SetupDraft = createContext<{
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
} | null>(null);

// Only form values survive a live access check. The protected UI still unmounts.
export function SetupDraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  return <SetupDraft value={{ draft, setDraft }}>{children}</SetupDraft>;
}

export function useSetupDraft() {
  const context = useContext(SetupDraft);
  if (!context) throw new Error("Missing setup draft context");
  return context;
}
