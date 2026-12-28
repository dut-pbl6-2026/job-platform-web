import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Button, EmptyState, Icon, PageHead, Pagination, SkeletonBlock, cx } from "../components/ui";
import { InboxComposeDialog } from "../components/InboxComposeDialog";
import { RichTextEditor, RichTextView } from "../components/RichTextEditor";
import { useAuth } from "../contexts/AuthContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { formatDateTime, formatDayTime } from "../lib/dates";
import { saveBlob } from "../lib/download";
import { fetchEmailAttachment, fetchEmailThread, fetchEmailThreads, replyToEmailThread } from "../lib/emailApi";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { newIdempotencyKey } from "../lib/idempotency";
import { isRichTextEmpty, richTextToPlain, sanitizeRichText } from "../lib/richText";
import { isRecruiter, isUser } from "../lib/roles";
import { showToast } from "../lib/toastBus";
import type { EmailAttachment, EmailMessage, EmailThread, EmailThreadSummary } from "../types/email";

const PAGE_SIZE = 20;
/** The service replaces bodies with this marker once the retention period has passed. */
const REDACTED = "[redacted]";

const same = (a: string, b: string | undefined) => a.toLowerCase() === (b ?? "").toLowerCase();
/** Candidate views mask the other side to the thread's reply alias (app-<id>@reply.<domain>); label it as a person. */
const isReplyAlias = (address: string | undefined) => /^app-[0-9a-f]{32}@reply\./i.test(address ?? "");

export default function EmailInboxPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("emailInbox.documentTitle"));

  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(0);
  const [composing, setComposing] = useState(false);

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
      <PageHead
        title={t("emailInbox.title")}
        actions={
          isRecruiter(user?.role) ? (
            <Button icon="send" onClick={() => setComposing(true)}>
              {t("emailInbox.compose")}
            </Button>
          ) : undefined
        }
      />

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

      <InboxComposeDialog
        open={composing}
        onClose={() => setComposing(false)}
        onSent={(threadId) => {
          showToast({ kind: "success", title: t("emailInbox.composeSent") });
          void queryClient.invalidateQueries({ queryKey: ["emailThreads"] });
          if (threadId) select(threadId);
        }}
      />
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
  const other = last
    ? mine
      ? t("emailInbox.you")
      : isReplyAlias(last.fromAddress)
        ? t("emailInbox.recruiterLabel")
        : (last.fromName ?? last.fromAddress)
    : "";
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
  const fromLabel = mine
    ? t("emailInbox.you")
    : isReplyAlias(message.fromAddress)
      ? t("emailInbox.recruiterLabel")
      : (message.fromName ?? message.fromAddress);
  // The reply alias is a routing address, not a person.
  const to = (message.toAddresses?.length ? message.toAddresses : [message.toAddress]).filter(
    (address) => address && !same(address, replyAlias),
  );
  const cc = (message.ccAddresses ?? []).filter((address) => address && !same(address, replyAlias));
  const redacted = message.body === REDACTED;
  const rich = !redacted && message.bodyHtml ? sanitizeRichText(message.bodyHtml) : "";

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
          <strong>{fromLabel}</strong>
          {to.length > 0 && <span> {t("emailInbox.to", { address: to.join(", ") })}</span>}
          {cc.length > 0 && (
            <span className="jp-inbox-cc"> {t("emailInbox.ccLabel", { addresses: cc.join(", ") })}</span>
          )}
        </span>
        <time dateTime={message.sentAtUtc}>{formatDateTime(message.sentAtUtc)}</time>
      </div>
      {redacted ? (
        <p className="jp-inbox-message-body is-redacted">{t("emailInbox.redacted")}</p>
      ) : rich ? (
        <RichTextView html={rich} className="jp-inbox-message-body jp-inbox-message-rich" />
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
  const [bodyHtml, setBodyHtml] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = useRef<{ html: string; key: string } | null>(null);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (sending) return;
    if (isRichTextEmpty(bodyHtml)) {
      setError(t("emailInbox.replyRequired"));
      return;
    }
    const html = sanitizeRichText(bodyHtml);
    const plain = richTextToPlain(html).trim();
    if (draft.current?.html !== html) draft.current = { html, key: newIdempotencyKey() };

    setSending(true);
    setError(null);
    try {
      await replyToEmailThread(threadId, plain, draft.current.key, html);
      draft.current = null;
      setBodyHtml("");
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
      <RichTextEditor
        id="inbox-reply"
        label={t("emailInbox.replyLabel")}
        value={bodyHtml}
        onChange={(html) => setBodyHtml(html)}
        placeholder={t("emailInbox.replyPlaceholder")}
        minHeight={96}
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
