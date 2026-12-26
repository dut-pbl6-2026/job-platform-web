import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CheckInbox } from "../components/CheckInbox";
import { Alert, AuthLayout, Button, ButtonLink, Field, Input } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { validateEmail } from "../lib/validation";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export default function ForgotPasswordPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("auth.forgot.title"));
  const { forgotPassword } = useAuth();
  const [email, setEmail] = useState("");
  const [emailErr, setEmailErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const v = validateEmail(email);
    setEmailErr(v);
    if (v) {
      document.getElementById("forgot-email")?.focus();
      return;
    }
    setLoading(true);
    try {
      await forgotPassword(email.trim());
      setSent(true);
    } catch (ex: unknown) {
      setErr(httpStatus(ex) === 429 ? t("auth.forgot.rateLimited") : apiErrorMessage(ex, t("auth.forgot.failed")));
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <AuthLayout title={t("auth.inbox.title")}>
        <CheckInbox message={t("auth.forgot.sent")} email={email.trim()}>
          <ButtonLink size="lg" block to="/login">
            {t("auth.forgot.backToLogin")}
          </ButtonLink>
          <Button variant="secondary" block onClick={() => setSent(false)}>
            {t("auth.inbox.otherEmail")}
          </Button>
        </CheckInbox>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t("auth.forgot.title")}
      lead={t("auth.forgot.lead")}
      footer={
        <Link className="jp-link" to="/login">
          {t("auth.forgot.backToLogin")}
        </Link>
      }
    >
      {err && <Alert tone="error">{err}</Alert>}

      <form className="jp-form" onSubmit={onSubmit} noValidate>
        <Field id="forgot-email" label={t("auth.register.emailLabel")} error={emailErr}>
          <Input
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="ten@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Button type="submit" size="lg" block loading={loading}>
          {loading ? t("auth.forgot.submitting") : t("auth.forgot.submit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
