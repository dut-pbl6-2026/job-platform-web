import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { McpConnect } from "../components/McpConnect";
import { Alert, Button, EmptyState, PageHead, SkeletonBlock, ConfirmDialog } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchConnectedApps, revokeConnectedApp, type ConnectedApp } from "../lib/connectedAppsApi";
import { formatDate } from "../lib/dates";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { isKnownScope, SCOPE_GROUPS } from "../lib/oauthScopes";
import { queryKeys } from "../lib/queryClient";
import { showToast } from "../lib/toastBus";
import { useConfirmState } from "../hooks/useConfirmState";

export default function ConnectedAppsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("connectedApps.title"));
  const queryClient = useQueryClient();
  const apps = useQuery({ queryKey: queryKeys.connectedApps, queryFn: fetchConnectedApps, staleTime: 0 });

  const reload = () => queryClient.invalidateQueries({ queryKey: queryKeys.connectedApps });

  return (
    <main className="jp-page">
      <PageHead title={t("connectedApps.title")} lead={t("connectedApps.lead")} />
      <div className="jp-apps-layout">
        <div className="jp-apps-list">
          <McpConnect />
          <h2 className="jp-h3">{t("connectedApps.connected")}</h2>
          {apps.isPending && <SkeletonBlock height={240} label={t("connectedApps.loading")} />}
          {apps.isError && (
            <Alert
              tone="error"
              action={
                <Button variant="secondary" loading={apps.isFetching} onClick={() => void apps.refetch()}>
                  {t("jobs.retry")}
                </Button>
              }
            >
              {loadErrorMessage(apps.error, t("connectedApps.loadWhat"))}
            </Alert>
          )}
          {apps.data?.length === 0 && (
            <div className="jp-apps-none">
              <EmptyState title={t("connectedApps.empty")}>{t("connectedApps.emptyText")}</EmptyState>
            </div>
          )}
          {apps.data?.map((app) => (
            <AppCard key={app.clientId} app={app} onRevoked={reload} />
          ))}
        </div>
        <aside className="jp-apps-aside">
          {/* The one warning worth reading unasked; how access works is a click away. */}
          <p>{t("connectedApps.about3")}</p>
          <details>
            <summary>{t("connectedApps.aboutTitle")}</summary>
            <ul>
              <li>{t("connectedApps.about1")}</li>
              <li>{t("connectedApps.about2")}</li>
            </ul>
          </details>
        </aside>
      </div>
    </main>
  );
}

function AppCard({ app, onRevoked }: { app: ConnectedApp; onRevoked: () => Promise<void> }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useConfirmState(busy);
  const granted = new Set(app.scopes);
  const groups = SCOPE_GROUPS.map((group) => ({
    ...group,
    permissions: group.permissions.filter((permission) => granted.has(permission.scope)),
  })).filter((group) => group.permissions.length > 0);
  // A granted permission must never be hidden, so one this app has no label for is shown by its name.
  const other = app.scopes.filter((scope) => !isKnownScope(scope));

  async function revoke() {
    setBusy(true);
    try {
      await revokeConnectedApp(app.clientId);
      showToast({ kind: "success", title: t("connectedApps.revoked", { name: app.clientName }) });
    } catch (e) {
      // 404: it was already disconnected elsewhere; the reload below shows that.
      if (httpStatus(e) !== 404) {
        showToast({ kind: "error", title: apiErrorMessage(e, t("connectedApps.revokeFailed")) });
        setBusy(false);
        return;
      }
    }
    await onRevoked();
    setBusy(false);
  }

  return (
    <article className="jp-app-card">
      <header className="jp-app-card-head">
        <div>
          <h3 className="jp-h3">{app.clientName}</h3>
          <p className="jp-muted">{t("connectedApps.grantedOn", { date: formatDate(app.grantedAt) })}</p>
        </div>
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          {t("connectedApps.revoke")}
        </Button>
        <ConfirmDialog
          open={confirming}
          title={t("connectedApps.confirm", { name: app.clientName })}
          confirmLabel={t("connectedApps.confirmAction")}
          busy={busy}
          onConfirm={() => void revoke()}
          onClose={() => setConfirming(false)}
        />
      </header>
      <div className="jp-app-card-scopes">
        {groups.map((group) => (
          <section key={group.title}>
            <h4>{t(group.title) as string}</h4>
            <ul>
              {group.permissions.map((permission) => (
                <li key={permission.scope}>
                  {t(permission.label) as string}
                  {permission.tag && (
                    <span className="jp-app-card-tag">{t(`connectedApps.tags.${permission.tag}`)}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {other.length > 0 && (
          <section>
            <h3>{t("connectedApps.groups.other")}</h3>
            <ul>
              {other.map((scope) => (
                <li key={scope}>{scope}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}
