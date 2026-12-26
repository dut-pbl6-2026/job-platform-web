import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Button, EmptyState, Icon, PageHead, Pagination, SkeletonBlock, Textarea, cx } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { formatDateTime, formatDayTime } from "../lib/dates";
import { saveBlob } from "../lib/download";
import { fetchEmailAttachment, fetchEmailThread, fetchEmailThreads, replyToEmailThread } from "../lib/emailApi";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { newIdempotencyKey } from "../lib/idempotency";
import { isRecruiter, isUser } from "../lib/roles";
import { showToast } from "../lib/toastBus";
import type { EmailAttachment, EmailMessage, EmailThread, EmailThreadSummary } from "../types/email";

const PAGE_SIZE = 20;
const MAX_REPLY = 200_000;
/** The service replaces bodies with this marker once the retention period has passed. */
const REDACTED = "[redacted]";

const same = (a: string, b: string | undefined) => a.toLowerCase() === (b ?? "").toLowerCase();

export default function EmailInboxPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("emailInbox.documentTitle"));

  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(0);

  const threads = useQuery({
    queryKey: ["emailThreads", page],
    queryFn: () => fetchEmailThreads(page + 1, PAGE_SIZE),
    staleTime: 30_000,
  });
  const items = threads.data?.items ?? [];
  // Like a mail client, the newest conversation is open until another one is chosen.
  const selectedId = params.get("thread") ?? items[0]?.id ?? null;
  const totalPages = threads.data ? Math.max(1, Math.ceil(threads.data.total / threads.data.size)) : 1;

  const select = (id: string | null) => setParams(id ? { thread: id } : {}, { replace: true });

  function onListKey(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const next = buttons.indexOf(event.target as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1);
    buttons[next]?.focus();
    buttons[next]?.click();
  }

  return (
    <main className="jp-page jp-inboxpage">
      <PageHead title={t("emailInbox.title")} lead={t("emailInbox.lead")} />

      {threads.isPending && <SkeletonBlock height={420} label={t("emailInbox.loading")} />}

      {threads.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void threads.refetch()}>
              {t("emailInbox.retry")}
            </Button>
          }
        >
          {loadErrorMessage(threads.error, t("emailInbox.loadWhat"))}
        </Alert>
      )}

      {threads.data && items.length === 0 && !params.get("thread") && (
        <div className="jp-inbox-none">
          <EmptyState title={t("emailInbox.empty")}>{t("emailInbox.emptyText")}</EmptyState>
        </div>
      )}

      {threads.data && (items.length > 0 || params.get("thread")) && (
        <div className={cx("jp-inbox", params.get("thread") && "is-detail")}>
          <section className="jp-inbox-list" aria-label={t("emailInbox.threads")}>
            <ul className="jp-inbox-items" onKeyDown={onListKey}>
              {items.map((item) => (
                <ThreadRow
                  key={item.id}
                  item={item}
                  myEmail={user?.email}
                  active={item.id === selectedId}
                  onSelect={() => select(item.id)}
                />
              ))}
            </ul>
            {totalPages > 1 && (
              <Pagination
                page={page}
                totalPages={totalPages}
                onPage={(next) => {
                  setPage(next);
                  select(null);
                }}
              />
            )}
          </section>

          {selectedId ? (
            <ThreadPane key={selectedId} threadId={selectedId} onBack={() => select(null)} />
          ) : (
            <section className="jp-inbox-detail">
              <EmptyState title={t("emailInbox.selectThread")}>{t("emailInbox.selectThreadText")}</EmptyState>
            </section>
          )}
        </div>
      )}
    </main>
  );
}

function ThreadRow({
  item,
  myEmail,
  active,
  onSelect,
}: {
  item: EmailThreadSummary;
  myEmail: string | undefined;
  active: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const last = item.lastMessage;
  const mine = last ? same(last.fromAddress, myEmail) : false;
  // A list row does not carry the reply alias, so my own last message is labelled by author, not recipient.
  const other = last ? (mine ? t("emailInbox.you") : last.fromAddress) : "";
  const snippet = !last ? t("emailInbox.noMessage") : last.body === REDACTED ? t("emailInbox.redacted") : last.body;

  return (
    <li>
      <button
        type="button"
        className={cx("jp-inbox-item", active && "is-active")}
        aria-current={active ? "true" : undefined}
        onClick={onSelect}
      >
        <span className="jp-inbox-item-top">
          <span className="jp-inbox-who">{other}</span>
          <time dateTime={item.lastMessageAt}>{formatDayTime(item.lastMessageAt)}</time>
        </span>
        <strong>{item.subject}</strong>
        <span className="jp-inbox-item-top">
          <span className="jp-inbox-snippet">{snippet}</span>
          {item.messageCount > 1 && (
            <span className="jp-tab-count" title={t("emailInbox.messageCount", { count: item.messageCount })}>
              {item.messageCount}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function ThreadPane({ threadId, onBack }: { threadId: string; onBack: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const thread = useQuery({
    queryKey: ["emailThread", threadId],
    queryFn: () => fetchEmailThread(threadId),
    staleTime: 0,
  });
  const end = useRef<HTMLDivElement>(null);
  const count = thread.data?.messages.length ?? 0;

  // Open at the newest message, inside the pane only.
  useEffect(() => {
    const scroller = end.current?.parentElement;
    if (count > 1 && scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [count]);

  if (thread.isPending) {
    return (
      <section className="jp-inbox-detail">
        <SkeletonBlock height={320} label={t("emailInbox.loadingThread")} />
      </section>
    );
  }

  if (thread.isError) {
    const gone = httpStatus(thread.error) === 404;
    return (
      <section className="jp-inbox-detail">
        {gone ? (
          <EmptyState title={t("emailInbox.threadGone")}>{t("emailInbox.threadGoneText")}</EmptyState>
        ) : (
          <Alert
            tone="error"
            action={
              <Button variant="secondary" onClick={() => void thread.refetch()}>
                {t("emailInbox.retry")}
              </Button>
            }
          >
            {loadErrorMessage(thread.error, t("emailInbox.loadThreadWhat"))}
          </Alert>
        )}
      </section>
    );
  }

  const data: EmailThread = thread.data;
  const applicationHref = isRecruiter(user?.role)
    ? `/recruiter/applications/${data.applicationId}`
    : isUser(user?.role)
      ? `/applications/${data.applicationId}`
      : null;

  return (
    <section className="jp-inbox-detail" aria-label={t("emailInbox.detailLabel")}>
      <header className="jp-inbox-head">
        <button type="button" className="jp-inbox-back" onClick={onBack}>
          <Icon name="arrowLeft" size={16} /> {t("emailInbox.backToList")}
        </button>
        <h2 className="jp-h3">{data.subject}</h2>
        {applicationHref && (
          <Link className="jp-btn jp-btn--secondary" to={applicationHref}>
            {t("emailInbox.openApplication")}
          </Link>
        )}
      </header>

      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to be reachable by keyboard */}
      <div className="jp-inbox-scroll" tabIndex={0}>
        <ol className="jp-inbox-messages">
          {data.messages.map((message) => (
            <Message
              key={message.id}
              threadId={data.id}
              message={message}
              replyAlias={data.replyAlias}
              myEmail={user?.email}
            />
          ))}
        </ol>
        <div ref={end} />
      </div>

      <ReplyComposer threadId={data.id} />
    </section>
  );
}

function Message({
  threadId,
  message,
  replyAlias,
  myEmail,
}: {
  threadId: string;
  message: EmailMessage;
  replyAlias: string;
  myEmail: string | undefined;
}) {
  const { t } = useTranslation();
  // "Outbound" only means "sent from the app", by either side, so authorship is decided by address.
  const mine = same(message.fromAddress, myEmail);
  // The reply alias is a routing address, not a person.
  const to = (message.toAddresses?.length ? message.toAddresses : [message.toAddress]).filter(
    (address) => address && !same(address, replyAlias),
  );

  async function download(attachment: EmailAttachment) {
    try {
      saveBlob(await fetchEmailAttachment(threadId, attachment.id), attachment.fileName);
    } catch (e) {
      showToast({
        kind: "error",
        title:
          httpStatus(e) === 404 ? t("emailInbox.attachmentGone") : apiErrorMessage(e, t("emailInbox.attachmentFailed")),
      });
    }
  }

  return (
    <li className={cx("jp-inbox-message", mine && "is-mine")}>
      <div className="jp-inbox-message-head">
        <span>
          <strong>{mine ? t("emailInbox.you") : message.fromAddress}</strong>
          {to.length > 0 && <span> {t("emailInbox.to", { address: to.join(", ") })}</span>}
        </span>
        <time dateTime={message.sentAtUtc}>{formatDateTime(message.sentAtUtc)}</time>
      </div>
      {message.body === REDACTED ? (
        <p className="jp-inbox-message-body is-redacted">{t("emailInbox.redacted")}</p>
      ) : (
        <p className="jp-inbox-message-body">{message.body}</p>
      )}
      {message.attachments.length > 0 && (
        <ul className="jp-inbox-attachments">
          {message.attachments.map((attachment) => (
            <li key={attachment.id}>
              <Button variant="secondary" icon="download" onClick={() => void download(attachment)}>
                {attachment.fileName}
                <span className="jp-muted">{Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function ReplyComposer({ threadId }: { threadId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = useRef<{ text: string; key: string } | null>(null);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = text.trim();
    if (sending) return;
    if (!body) {
      setError(t("emailInbox.replyRequired"));
      return;
    }
    if (draft.current?.text !== body) draft.current = { text: body, key: newIdempotencyKey() };

    setSending(true);
    setError(null);
    try {
      await replyToEmailThread(threadId, body, draft.current.key);
      draft.current = null;
      setText("");
      showToast({ kind: "success", title: t("emailInbox.sent") });
      await queryClient.invalidateQueries({ queryKey: ["emailThread", threadId] });
      await queryClient.invalidateQueries({ queryKey: ["emailThreads"] });
    } catch (e) {
      const status = httpStatus(e);
      setError(
        status === 409
          ? t("emailInbox.nobodyElse")
          : status === 503
            ? t("emailInbox.unavailable")
            : apiErrorMessage(e, t("emailInbox.sendFailed")),
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="jp-inbox-reply" onSubmit={(event) => void submit(event)}>
      {error && <Alert tone="error">{error}</Alert>}
      <label className="jp-sr-only" htmlFor="inbox-reply">
        {t("emailInbox.replyLabel")}
      </label>
      <Textarea
        id="inbox-reply"
        rows={3}
        maxLength={MAX_REPLY}
        value={text}
        placeholder={t("emailInbox.replyPlaceholder")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void submit();
        }}
      />
      <div className="jp-inbox-reply-foot">
        <span className="jp-muted">{t("emailInbox.sendHint")}</span>
        <Button type="submit" icon="send" loading={sending}>
          {t("emailInbox.send")}
        </Button>
      </div>
    </form>
  );
}
