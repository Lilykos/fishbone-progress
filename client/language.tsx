import React, { createContext, useContext } from "react";
import { messagesFor } from "./i18n";

// Orca (#83): the panel always renders English. A `display.language` value an
// older build stored in Orca's settings is never read, so it can't break the
// panel or switch it back; the catalogs stay for the rest of the i18n plumbing.
const ENGLISH = { locale: "en" as const, messages: messagesFor("en") };

const LanguageContext = createContext<typeof ENGLISH | null>(null);

export function ProgressLanguageProvider({ children }: { children: React.ReactNode }) {
  return <LanguageContext.Provider value={ENGLISH}>{children}</LanguageContext.Provider>;
}

export function useProgressLanguage() {
  const language = useContext(LanguageContext);
  if (!language) throw new Error("ProgressLanguageProvider is missing");
  return language;
}
