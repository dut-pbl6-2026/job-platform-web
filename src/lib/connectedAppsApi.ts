import { api } from "./api";

/** An application (an AI assistant, for instance) the user allowed to act on their account through OAuth. */
export type ConnectedApp = {
  clientId: string;
  clientName: string;
  scopes: string[];
  grantedAt: string;
};

export async function fetchConnectedApps(): Promise<ConnectedApp[]> {
  const { data } = await api.get("/auth/oauth/consents");
  return (data as { items: ConnectedApp[] }).items;
}

export async function revokeConnectedApp(clientId: string): Promise<void> {
  await api.delete(`/auth/oauth/consents/${encodeURIComponent(clientId)}`);
}
