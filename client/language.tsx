import React, { createContext, useContext } from "react";
import { messages } from "./i18n";

// Orca (#83, #91): the panel always renders English, and there is no second
// catalog or language selection left. A `display.language` value an older build
// stored in Orca's settings is never read, so it can't break the panel or
// switch it back.
const ENGLISH = { messages };

const LanguageContext = createContext<typeof ENGLISH | null>(null);

export function ProgressLanguageProvider({ children }: { children: React.ReactNode }) {
  return <LanguageContext.Provider value={ENGLISH}>{children}</LanguageContext.Provider>;
}

export function useProgressLanguage() {
  const language = useContext(LanguageContext);
  if (!language) throw new Error("ProgressLanguageProvider is missing");
  return language;
}
