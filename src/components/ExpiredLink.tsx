import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CheckInbox } from "./CheckInbox";
import { Alert, AuthLayout, Button, Field, Icon, Input } from "./ui";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { validateEmail } from "../lib/validation";

/**
 * A link from an email that no longer works (verification or password reset): not the person's mistake,
 * so no red. One field, one button that asks for a new link, then the check-your-inbox state.
 */
export function ExpiredLink({
  send,
  sentMessage,
  rateLimitedMessage,
  failedMessage,
}: {
  send: (email: string) => Promise<unknown>;
  sentMessage: string;
  rateLimitedMessage: string;
  failedMessage: string;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const invalid = validateEmail(email.trim());
    setFieldErr(invalid);
    if (invalid) {
      document.getElementById("expired-email")?.focus();
      return;
    }
    setSending(true);
    try {
      await send(email.trim());
      setSent(true);
    } catch (ex: unknown) {
      setErr(httpStatus(ex) === 429 ? rateLimitedMessage : apiErrorMessage(ex, failedMessage));
    } finally {
      setSending(false);
    }
  }

  const footer = (
    <Link className="jp-link" to="/login">
      {t("auth.expired.backToLogin")}
    </Link>
  );

  if (sent) {
    return (
      <AuthLayout title={t("auth.inbox.title")} footer={footer}>
        <CheckInbox message={sentMessage} email={email.trim()}>
          <Button variant="secondary" block onClick={() => setSent(false)}>
            {t("auth.inbox.otherEmail")}
          </Button>
        </CheckInbox>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("auth.expired.title")} footer={footer}>
      <span className="jp-expired-icon" aria-hidden="true">
        <Icon name="clock" size={28} />
      </span>
      <p className="jp-expired-line">{t("auth.expired.line")}</p>
      {err && <Alert tone="error">{err}</Alert>}
      <form className="jp-form" onSubmit={onSubmit} noValidate>
        <Field id="expired-email" label={t("auth.register.emailLabel")} error={fieldErr}>
          <Input
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Button type="submit" size="lg" block loading={sending}>
          {t("auth.expired.send")}
        </Button>
      </form>
    </AuthLayout>
  );
}
