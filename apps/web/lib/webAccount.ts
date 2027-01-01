"use client";

import { createContext, useContext } from "react";

export const WebAccountContext = createContext<string | null>(null);

export function useWebAccountId() {
  const userId = useContext(WebAccountContext);
  if (!userId) throw new Error("This page requires a signed-in account.");
  return userId;
}
