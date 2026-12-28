import React from "react";
import ReactDOM from "react-dom/client";
// Imported first: the resources must be ready before any module calls t() at import time.
import "./i18n";
import App from "./App";
import { migrateLegacyTokens } from "./lib/api";
import { MOCKS_ENABLED } from "./lib/config";
import { applyStoredTheme } from "./lib/theme";
import "./styles/fonts.css";
import "./styles/tokens.css"; // tokens and base rules first: everything below reads them
import "./styles/ui.css"; // shared components (.jp-*)
import "./styles/richText.css";
import "./styles/docs.css";
import "./styles/board.css";
import "./styles/detail.css";
import "./styles/apply.css";
import "./styles/engagement.css";
import "./styles/score.css";
import "./styles/authform.css";
import "./styles/account.css";
import "./styles/cvBuilder.css";
import "./styles/emailInbox.css";
import "./styles/collaboration.css";
import "./styles/admin.css";
import "./styles/recruiter.css";
import "./styles/home.css";
import "./styles/workspace.css";
import "./styles/dashboard.css";
import "./styles/company.css";
import "./styles/recommended.css";
import "./styles/toast.css";
import "./styles/footer.css";

// Older builds fell back to localStorage mocks on every API error and kept the user's profile there in
// plain text (phone, address, date of birth), plus applications, admin data and chat history. With mocks
// off nothing reads these keys any more: remove them so the PII does not stay in the browser.
if (!MOCKS_ENABLED) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("jp.mock.")) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable (blocked cookies / private mode): nothing to clean */
  }
}

// Before the first request: a session kept in localStorage by an older build moves into the cookie.
migrateLegacyTokens();
applyStoredTheme();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
