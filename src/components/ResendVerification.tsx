import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button } from "./ui";
import { resendVerification } from "../lib/api";
import { apiErrorMessage, httpStatus } from "../lib/http";

const COOLDOWN_MS = 60_000;

type Notice = { tone: "success" | "error"; text: string };

/**
 * Asks auth-svc for a new verification link to the address just registered. The button is disabled for 60 seconds after a successful send.
 */
export function ResendVerification({ email }: { email: string }) {
  const { t } = useTranslation();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sending, setSending] = useState(false);
  const [cooldownEnd, setCooldownEnd] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (cooldownEnd === null) return;
    const id = window.setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= cooldownEnd) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownEnd]);

  const secondsLeft = cooldownEnd === null ? 0 : Math.max(0, Math.ceil((cooldownEnd - now) / 1000));

  async function onSend() {
    setNotice(null);
    setSending(true);
    try {
      await resendVerification(email);
      const sentAt = Date.now();
      setNow(sentAt);
      setCooldownEnd(sentAt + COOLDOWN_MS);
      // The server answers 202 for every address, so the message says "if", never "sent".
      setNotice({ tone: "success", text: t("auth.resend.sent") });
    } catch (ex: unknown) {
      setNotice({
        tone: "error",
        text: httpStatus(ex) === 429 ? t("auth.resend.rateLimited") : apiErrorMessage(ex, t("auth.resend.sendFailed")),
      });
    } finally {
      setSending(false);
    }
  }

  const cooling = secondsLeft > 0;

  return (
    <div className="jp-resend">
      <Button type="button" variant="secondary" block loading={sending} disabled={cooling} onClick={onSend}>
        {cooling ? t("auth.resend.countdown", { seconds: secondsLeft }) : t("auth.resend.send")}
      </Button>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
    </div>
  );
}
