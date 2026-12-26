import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { fetchDirectory, fetchHiringTeams } from "./collaborationApi";
import { apiErrorMessage, httpStatus } from "./http";
import i18n from "../i18n";

/** Company directory and a way to name any user id. Ids themselves are never shown. */
export function usePeople() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const directory = useQuery({ queryKey: ["collab", "directory"], queryFn: fetchDirectory, staleTime: 5 * 60_000 });
  const people = directory.data ?? [];

  function nameOf(userId: string | null | undefined, fallback?: string | null): string {
    if (!userId) return t("collab.nobody");
    if (userId === user?.id) return t("collab.you");
    const found = people.find((person) => person.userId === userId);
    return found?.fullName || found?.email || fallback || t("collab.formerMember");
  }

  return { directory, people, nameOf, me: user?.id };
}

/** Observers of a job's hiring team can read but not change anything. */
export function useJobReadOnly(jobId: string | undefined): boolean {
  const { user } = useAuth();
  const teams = useQuery({
    queryKey: ["collab", "teams", jobId],
    queryFn: () => fetchHiringTeams(jobId!),
    enabled: Boolean(jobId),
    staleTime: 30_000,
  });
  const roles = (teams.data ?? []).flatMap((team) =>
    team.members.filter((member) => member.userId === user?.id).map((member) => member.role),
  );
  return roles.length > 0 && roles.every((role) => role === "Observer");
}

/** The collaboration services answer 403 for hiring-team rules and 503 when a dependency is down. */
export function collabError(error: unknown, fallback: string): string {
  switch (httpStatus(error)) {
    case 403:
      return i18n.t("collab.forbidden");
    case 503:
      return i18n.t("collab.unavailable");
    default:
      return apiErrorMessage(error, fallback);
  }
}
