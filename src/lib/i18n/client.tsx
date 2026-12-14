"use client";

import { createContext, use } from "react";
import { translator, type Lang, type T } from "./index";

const LangContext = createContext<Lang>("en");

/** Wraps the teacher and parent apps with the user's language (the admin panel stays English). */
export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext value={lang}>{children}</LangContext>;
}

export function useT(): T {
  return translator(use(LangContext));
}
