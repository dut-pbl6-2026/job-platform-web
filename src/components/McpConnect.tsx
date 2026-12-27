import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { isRecruiter } from "../lib/roles";
import { showToast } from "../lib/toastBus";
import { Tabs } from "./Tabs";
import { Button } from "./ui";

/** Product names are proper nouns; the steps under each are translated. */
const CLIENTS = [
  { key: "chatgpt", label: "ChatGPT" },
  { key: "claude", label: "Claude" },
  { key: "claudeCode", label: "Claude Code" },
  { key: "vscode", label: "VS Code" },
] as const;

type Client = (typeof CLIENTS)[number]["key"];

/** How to add Vialo to an AI app: the server address, the app's steps, and what to ask once connected. */
export function McpConnect() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [client, setClient] = useState<Client>("chatgpt");
  // The gateway serves MCP on the same origin as the web app.
  const url = `${window.location.origin}/mcp`;
  const command = `claude mcp add --transport http vialo ${url}`;
  const steps = t(`connectedApps.connect.steps.${client}`, { returnObjects: true }) as string[];
  const examples = t(`connectedApps.connect.examples.${isRecruiter(user?.role) ? "recruiter" : "candidate"}`, {
    returnObjects: true,
  }) as string[];

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast({ kind: "success", title: t("connectedApps.connect.copied") });
    } catch {
      showToast({ kind: "error", title: t("connectedApps.connect.copyFailed") });
    }
  }

  const copyRow = (value: string, label: string) => (
    <div className="jp-mcp-copy">
      <code>{value}</code>
      <Button variant="secondary" size="sm" aria-label={label} onClick={() => void copy(value)}>
        {t("connectedApps.connect.copy")}
      </Button>
    </div>
  );

  return (
    <section className="jp-mcp" aria-labelledby="jp-mcp-title">
      <h2 id="jp-mcp-title" className="jp-h3">
        {t("connectedApps.connect.title")}
      </h2>
      {copyRow(url, t("connectedApps.connect.copyAddress"))}
      <Tabs label={t("connectedApps.connect.appsLabel")} items={[...CLIENTS]} value={client} onChange={setClient}>
        <ol className="jp-mcp-steps">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {client === "claudeCode" && copyRow(command, t("connectedApps.connect.copyCommand"))}
      </Tabs>
      <h3>{t("connectedApps.connect.examplesTitle")}</h3>
      <ul className="jp-mcp-examples">
        {examples.map((example) => (
          <li key={example}>{example}</li>
        ))}
      </ul>
    </section>
  );
}
