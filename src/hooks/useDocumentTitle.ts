import { useEffect } from "react";

export const APP_NAME = "Vialo";

/** Sets the browser tab title to "<title> — Vialo". Pass undefined to leave it unchanged. */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} — ${APP_NAME}`;
  }, [title]);
}
