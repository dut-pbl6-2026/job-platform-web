import type { ParseKeys } from "i18next";

/**
 * The permissions an app can hold, grouped and ordered like the consent screen
 * (auth-svc OAuthPages.cs), so what the user agreed to reads the same here.
 */
type Permission = { scope: string; label: ParseKeys; tag?: "change" | "send" };

export const SCOPE_GROUPS: { title: ParseKeys; permissions: Permission[] }[] = [
  {
    title: "connectedApps.groups.profile",
    permissions: [
      { scope: "profile:read", label: "connectedApps.scopes.profileRead" },
      { scope: "profile:write", label: "connectedApps.scopes.profileWrite", tag: "change" },
      { scope: "cv:read", label: "connectedApps.scopes.cvRead" },
      { scope: "cv:write", label: "connectedApps.scopes.cvWrite", tag: "change" },
      { scope: "cv:generate", label: "connectedApps.scopes.cvGenerate", tag: "change" },
      { scope: "files:read", label: "connectedApps.scopes.filesRead" },
    ],
  },
  {
    title: "connectedApps.groups.jobs",
    permissions: [
      { scope: "jobs:read", label: "connectedApps.scopes.jobsRead" },
      { scope: "jobs:write", label: "connectedApps.scopes.jobsWrite", tag: "change" },
      { scope: "applications:candidate:read", label: "connectedApps.scopes.candidateRead" },
      { scope: "applications:candidate:write", label: "connectedApps.scopes.candidateWrite", tag: "change" },
      { scope: "applications:recruiter:read", label: "connectedApps.scopes.recruiterRead" },
      { scope: "applications:recruiter:write", label: "connectedApps.scopes.recruiterWrite", tag: "change" },
    ],
  },
  {
    title: "connectedApps.groups.interviews",
    permissions: [
      { scope: "interviews:read", label: "connectedApps.scopes.interviewsRead" },
      { scope: "interviews:write", label: "connectedApps.scopes.interviewsWrite", tag: "change" },
    ],
  },
  {
    title: "connectedApps.groups.collaboration",
    permissions: [
      { scope: "collaboration:read", label: "connectedApps.scopes.collaborationRead" },
      { scope: "collaboration:write", label: "connectedApps.scopes.collaborationWrite", tag: "change" },
    ],
  },
  {
    title: "connectedApps.groups.email",
    permissions: [
      { scope: "email:read", label: "connectedApps.scopes.emailRead" },
      { scope: "email:send", label: "connectedApps.scopes.emailSend", tag: "send" },
      { scope: "notifications:read", label: "connectedApps.scopes.notificationsRead" },
    ],
  },
];

export const isKnownScope = (scope: string) =>
  SCOPE_GROUPS.some((group) => group.permissions.some((permission) => permission.scope === scope));
