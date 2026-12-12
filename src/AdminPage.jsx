import { lazy, Suspense, useState, useMemo, useEffect, useRef } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Languages,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytes,
} from "firebase/storage";
import {
  app,
  db,
  CATEGORIES,
  categoryLabels,
  usePageMeta,
  getTextStats,
  sanitizeHTML,
  slugify,
  normalizeTranslations,
  hasEnglishTranslation,
  formatDate,
  formatStoredDate,
  cx,
  useEssays,
} from "./publication";
import { copy } from "./copy";
import {
  editorDrafts,
  warnBeforeUnload,
  confirmDiscard,
  clearEditorDraft,
} from "./adminDrafts";
const TipTapEditor = lazy(() => import("./TipTapEditor"));
const storage = getStorage(app);

export default function AdminPage({ admin, language, onSignOut, onLogin }) {
  return admin ? (
    <AdminPanel language={language} onSignOut={onSignOut} />
  ) : (
    <AdminLogin language={language} onLogin={onLogin} />
  );
}

const createEmptyEssay = () => ({
  title: "",
  id: "",
  excerpt: "",
  body: "",
  date: new Date().toISOString().slice(0, 10),
  status: "draft",
  categories: [],
  translations: {
    en: {
      title: "",
      excerpt: "",
      body: "",
    },
  },
});

function StatusBadge({ status, language }) {
  const live = status === "published";
  const t = copy[language].status;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        live
          ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-300"
          : "border-amber-300/20 bg-amber-300/10 text-amber-200",
      )}
    >
      {live ? <CheckCircle2 size={13} /> : <FileText size={13} />}
      {t[status] || status}
    </span>
  );
}

function AdminLogin({ language, onLogin }) {
  const t = copy[language].admin;
  usePageMeta(language, {
    title: t.loginTitle,
    description: t.loginBody,
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setErr("");
    try {
      setLoading(true);
      await signInWithEmailAndPassword(getAuth(app), email.trim(), password);
      onLogin();
    } catch (error) {
      console.error("Admin login failed:", error);
      setErr(t.loginError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-12">
      <form
        onSubmit={handleSubmit}
        className="w-full rounded-lg border border-line bg-surface p-6 shadow-none"
      >
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-md bg-accent/10 text-accent">
            <Lock size={18} />
          </span>
          <div>
            <h1 className="text-xl font-semibold text-ink">{t.loginTitle}</h1>
            <p className="text-sm text-muted">{t.loginBody}</p>
          </div>
        </div>
        <div className="space-y-3">
          <input
            className="field"
            type="email"
            aria-label={t.email}
            required
            placeholder={t.email}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
          />
          <input
            className="field"
            type="password"
            aria-label={t.password}
            required
            placeholder={t.password}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        {err && (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {err}
          </p>
        )}
        <button
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-md bg-accent px-4 py-3 text-sm font-semibold text-paper transition hover:bg-ink disabled:opacity-60"
          disabled={loading}
        >
          <ShieldCheck size={17} />
          {loading ? t.loginBusy : t.login}
        </button>
      </form>
    </section>
  );
}

const getStoredDate = (value) => {
  if (!value) return null;
  const date =
    typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatLogDay = (value, language) => {
  const date = getStoredDate(value);
  if (!date) return language === "en" ? "Unknown date" : "Onbekende datum";
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : "nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

const cleanStorageName = (value = "image") =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "image";

function AdminFeedbackInbox({ language }) {
  const t = copy[language];
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const qRef = query(
      collection(db, "feedback"),
      orderBy("createdAt", "desc"),
    );
    return onSnapshot(
      qRef,
      (snap) => {
        setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
        setError("");
      },
      (err) => {
        console.error("Feedback inbox sync failed:", err);
        setLoading(false);
        setError(t.feedback.loadError);
      },
    );
  }, [t.feedback.loadError]);

  const removeFeedback = async (id) => {
    const prompt =
      language === "nl"
        ? "Dit feedbackbericht definitief verwijderen?"
        : "Permanently delete this feedback?";
    if (!window.confirm(prompt)) return;
    try {
      setError("");
      await deleteDoc(doc(db, "feedback", id));
    } catch (err) {
      console.error("Feedback delete failed:", err);
      setError(t.admin.feedbackDeleteError);
    }
  };

  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <div className="mb-4 flex items-center gap-3">
        <MessageSquare className="text-accent" size={18} />
        <div>
          <h2 className="text-lg font-semibold text-ink">
            {t.feedback.inboxTitle}
          </h2>
          <p className="text-sm text-muted">
            {items.length} {t.nav.feedback.toLowerCase()}
          </p>
        </div>
      </div>
      {error && (
        <p className="mb-3 rounded-md border border-red-300/20 bg-red-300/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      {loading && <p className="text-sm text-muted">{t.firebase.loading}</p>}
      {!loading && !error && items.length === 0 && (
        <p className="text-sm text-muted">{t.feedback.emptyInbox}</p>
      )}
      <div className="space-y-3">
        {items.map((item) => (
          <article
            key={item.id}
            className="rounded-md border border-line bg-wash p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>{formatStoredDate(item.createdAt, language)}</span>
              <span className="rounded border border-line px-2 py-1 uppercase tracking-[0.14em]">
                {item.language || "nl"}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-sm leading-6 text-ink">
              {item.text}
            </p>
            <button
              type="button"
              onClick={() => removeFeedback(item.id)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-red-300 hover:border-red-300/35"
            >
              <Trash2 size={13} />
              {t.actions.deleteFeedback}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

function AdminCommentsPanel({ language }) {
  const t = copy[language];
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const qRef = query(
      collection(db, "comments"),
      orderBy("createdAt", "desc"),
    );
    return onSnapshot(
      qRef,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
        setError("");
      },
      (err) => {
        console.error("Admin comments sync failed:", err);
        setLoading(false);
        setError(t.admin.commentsLoadError);
      },
    );
  }, [t.admin.commentsLoadError]);

  const removeComment = async (id) => {
    const prompt =
      language === "nl"
        ? "Deze reactie definitief verwijderen?"
        : "Permanently delete this comment?";
    if (!window.confirm(prompt)) return;
    try {
      setError("");
      await deleteDoc(doc(db, "comments", id));
    } catch (err) {
      console.error("Comment delete failed:", err);
      setError(t.admin.commentsDeleteError);
    }
  };

  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <div className="mb-4 flex items-center gap-3">
        <MessageSquare className="text-accent" size={18} />
        <div>
          <h2 className="text-lg font-semibold text-ink">
            {t.admin.commentsTitle}
          </h2>
          <p className="text-sm text-muted">
            {comments.length} {t.comments.title.toLowerCase()}
          </p>
        </div>
      </div>
      {error && (
        <p className="mb-3 rounded-md border border-red-300/20 bg-red-300/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      {loading && <p className="text-sm text-muted">{t.firebase.loading}</p>}
      {!loading && !error && comments.length === 0 && (
        <p className="text-sm text-muted">{t.admin.commentsEmpty}</p>
      )}
      <div className="space-y-3">
        {comments.map((comment) => (
          <article
            key={comment.id}
            className="rounded-md border border-line bg-wash p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>{comment.articleId}</span>
              <span>{formatStoredDate(comment.createdAt, language)}</span>
            </div>
            <p className="font-semibold text-ink">
              {comment.name || (language === "nl" ? "Anoniem" : "Anonymous")}
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink">
              {comment.text}
            </p>
            <button
              type="button"
              onClick={() => removeComment(comment.id)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-red-300 hover:border-red-300/35"
            >
              <Trash2 size={13} />
              {t.actions.deleteComment}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

function AdminClarusLogsPanel({ language }) {
  const t = copy[language];
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [contextFilter, setContextFilter] = useState("all");
  const [expandedId, setExpandedId] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadLogs = async () => {
      const backendUrl = import.meta.env.VITE_BACKEND_URL;
      if (!backendUrl) {
        setError(t.admin.clarusLogsBackendMissing);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError("");
        const currentUser = getAuth(app).currentUser;
        const token = await currentUser?.getIdToken(true);
        if (!token) throw new Error(t.admin.clarusLogsAuthError);

        const res = await fetch(`${backendUrl}/admin/clarus/logs?limit=80`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok)
          throw new Error(data?.error || t.admin.clarusLogsLoadError);
        if (!cancelled) {
          const entries = Array.isArray(data.logs) ? data.logs : [];
          setLogs(entries);
          setExpandedId(entries[0]?.id || "");
        }
      } catch (err) {
        console.error("Clarus logs load failed:", err);
        if (!cancelled)
          setError(
            err instanceof Error ? err.message : t.admin.clarusLogsLoadError,
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadLogs();
    return () => {
      cancelled = true;
    };
  }, [
    reloadKey,
    t.admin.clarusLogsAuthError,
    t.admin.clarusLogsBackendMissing,
    t.admin.clarusLogsLoadError,
  ]);

  const logStats = useMemo(
    () => ({
      total: logs.length,
      completed: logs.filter((entry) => entry.status === "completed").length,
      refused: logs.filter((entry) =>
        String(entry.status || "").includes("refused"),
      ).length,
      errors: logs.filter((entry) => entry.error || entry.status === "error")
        .length,
    }),
    [logs],
  );

  const contextOptions = useMemo(() => {
    const contexts = Array.from(
      new Set(logs.map((entry) => entry.contextType || "essay")),
    );
    return ["all", ...contexts.sort()];
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return logs.filter((entry) => {
      const status = entry.status || (entry.error ? "error" : "completed");
      const statusMatch =
        statusFilter === "all" ||
        (statusFilter === "error" && (entry.error || status === "error")) ||
        (statusFilter === "refused" && String(status).includes("refused")) ||
        status === statusFilter;
      const contextMatch =
        contextFilter === "all" ||
        (entry.contextType || "essay") === contextFilter;
      const haystack = [
        entry.question,
        entry.answer,
        entry.error,
        entry.essayTitle,
        entry.essayId,
        entry.model,
        entry.contextType,
        entry.status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return (
        statusMatch && contextMatch && (!needle || haystack.includes(needle))
      );
    });
  }, [contextFilter, logs, search, statusFilter]);

  const groupedLogs = useMemo(() => {
    const groups = new Map();
    for (const entry of filteredLogs) {
      const key = formatLogDay(entry.timestamp, language);
      groups.set(key, [...(groups.get(key) || []), entry]);
    }
    return Array.from(groups.entries());
  }, [filteredLogs, language]);

  const statusOptions = [
    ["all", t.admin.clarusStatusAll],
    ["completed", t.admin.clarusCompleted],
    ["refused", t.admin.clarusRefused],
    ["error", t.admin.clarusErrored],
    ["started", t.admin.clarusStarted],
  ];

  return (
    <section className="min-w-0 rounded-lg border border-line bg-surface p-4 xl:col-span-2">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ShieldCheck className="text-accent" size={18} />
          <div>
            <h2 className="text-lg font-semibold text-ink">
              {t.admin.clarusLogsTitle}
            </h2>
            <p className="text-sm text-muted">{t.admin.clarusLogsSubtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          className="grid h-9 w-9 place-items-center rounded-md border border-line bg-wash text-muted transition hover:border-accent/30 hover:text-ink"
          aria-label={t.actions.refresh}
          title={t.actions.refresh}
          disabled={loading}
        >
          <RefreshCcw size={15} />
        </button>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <AdminStat label={t.admin.total} value={logStats.total} />
        <AdminStat
          label={t.admin.clarusCompleted}
          value={logStats.completed}
          tone="green"
        />
        <AdminStat
          label={t.admin.clarusRefused}
          value={logStats.refused}
          tone="amber"
        />
        <AdminStat
          label={t.admin.clarusErrored}
          value={logStats.errors}
          tone="red"
        />
      </div>

      <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px_220px]">
        <label className="relative block">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            size={17}
          />
          <input
            className="field pl-10"
            type="search"
            aria-label={t.admin.clarusSearch}
            placeholder={t.admin.clarusSearch}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          className="field"
          aria-label={t.admin.statusLabel}
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          {statusOptions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="field"
          aria-label="Context"
          value={contextFilter}
          onChange={(event) => setContextFilter(event.target.value)}
        >
          <option value="all">{t.admin.clarusContextAll}</option>
          {contextOptions
            .filter((value) => value !== "all")
            .map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
        </select>
      </div>

      {error && (
        <p className="mb-3 rounded-md border border-red-300/20 bg-red-300/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      {loading && <p className="text-sm text-muted">{t.firebase.loading}</p>}
      {!loading && logs.length === 0 && !error && (
        <p className="text-sm text-muted">{t.admin.clarusLogsEmpty}</p>
      )}
      {!loading && logs.length > 0 && filteredLogs.length === 0 && (
        <p className="rounded-md border border-line bg-wash p-4 text-sm text-muted">
          {t.admin.clarusNoMatches}
        </p>
      )}
      <div className="space-y-4">
        {groupedLogs.map(([day, entries]) => (
          <section
            key={day}
            className="rounded-md border border-line bg-wash p-3"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink">{day}</h3>
              <span className="rounded border border-line px-2 py-1 text-xs text-muted">
                {entries.length}
              </span>
            </div>
            <div className="space-y-2">
              {entries.map((entry) => {
                const open = expandedId === entry.id;
                const status =
                  entry.status || (entry.error ? "error" : "completed");
                const statusTone =
                  entry.error || status === "error"
                    ? "border-red-300/25 bg-red-300/10 text-red-300"
                    : String(status).includes("refused")
                      ? "border-amber-300/25 bg-amber-300/10 text-amber-200"
                      : "border-emerald-300/25 bg-emerald-300/10 text-emerald-300";

                return (
                  <article
                    key={entry.id}
                    className="rounded-md border border-line bg-surface"
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpandedId(open ? "" : entry.id)}
                      className="flex w-full items-start gap-3 p-3 text-left"
                    >
                      <span className="mt-0.5 text-muted">
                        {open ? (
                          <ChevronDown size={16} />
                        ) : (
                          <ChevronRight size={16} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={cx(
                              "rounded border px-2 py-1",
                              statusTone,
                            )}
                          >
                            {status}
                          </span>
                          <span className="rounded border border-line px-2 py-1 text-muted">
                            {entry.contextType || "essay"}
                          </span>
                          <span className="text-muted">
                            {formatStoredDate(entry.timestamp, language)}
                          </span>
                          <span className="text-muted">
                            {entry.model ||
                              (language === "nl"
                                ? "Onbekend model"
                                : "Unknown model")}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-sm font-medium leading-6 text-ink">
                          {entry.question || t.admin.clarusQuestion}
                        </p>
                        {(entry.essayTitle || entry.essayId) && (
                          <p className="mt-1 truncate text-xs text-accent">
                            {entry.essayTitle || entry.essayId}
                          </p>
                        )}
                      </div>
                    </button>

                    {open && (
                      <div className="border-t border-line p-4">
                        <div className="grid gap-4 lg:grid-cols-2">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                              {t.admin.clarusQuestion}
                            </p>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink">
                              {entry.question}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                              {entry.error
                                ? t.admin.clarusError
                                : t.admin.clarusAnswer}
                            </p>
                            <p
                              className={
                                entry.error
                                  ? "mt-2 whitespace-pre-wrap text-sm leading-6 text-red-300"
                                  : "mt-2 whitespace-pre-wrap text-sm leading-6 text-muted"
                              }
                            >
                              {entry.error || entry.answer || ""}
                            </p>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted">
                          <span className="rounded border border-line px-2 py-1">
                            id: {entry.id}
                          </span>
                          {entry.corpusSize !== undefined && (
                            <span className="rounded border border-line px-2 py-1">
                              corpus: {entry.corpusSize}
                            </span>
                          )}
                          {entry.essayId && (
                            <span className="rounded border border-line px-2 py-1">
                              {entry.essayId}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

function manuscriptFields(essay) {
  return {
    title: essay.title || "",
    id: essay.id || "",
    excerpt: essay.excerpt || "",
    body: essay.body || "",
    date: essay.date || "",
    status: essay.status || "draft",
    categories: essay.categories || [],
    translations: normalizeTranslations(essay),
  };
}

function sameManuscript(a, b) {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.excerpt === b.excerpt &&
    a.body === b.body &&
    a.date === b.date &&
    a.status === b.status &&
    a.translations.en.title === b.translations.en.title &&
    a.translations.en.excerpt === b.translations.en.excerpt &&
    a.translations.en.body === b.translations.en.body &&
    a.categories.length === b.categories.length &&
    a.categories.every((category, index) => category === b.categories[index])
  );
}

function AdminPanel({ language, onSignOut }) {
  const t = copy[language];
  const nl = language === "nl";
  usePageMeta(language, {
    title: t.admin.title,
    description: t.admin.workingTitle,
  });
  const { essays, loading, error: syncError } = useEssays(language, true);
  const [user] = useState(() => getAuth(app).currentUser);
  const [draft] = useState(() => editorDrafts.get(user));
  const [form, setForm] = useState(() => draft?.form || createEmptyEssay());
  const [savedForm, setSavedForm] = useState(draft?.savedForm || form);
  const [editorLanguage, setEditorLanguage] = useState(
    draft?.editorLanguage || "nl",
  );
  const [idTouched, setIdTouched] = useState(draft?.idTouched || false);
  const [editorVersion, setEditorVersion] = useState(0);
  const editorForm = useRef(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [pending, setPending] = useState("");
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [listMessage, setListMessage] = useState("");
  const isEditing = Boolean(savedForm.id);
  const dirty = !sameManuscript(form, savedForm);
  const busy = Boolean(pending) || uploading;
  const saving = pending === "save";

  useEffect(() => {
    if (!user || user.isAnonymous) return;
    if (dirty) {
      editorDrafts.set(user, { form, savedForm, idTouched, editorLanguage });
    } else {
      editorDrafts.delete(user);
    }
  }, [dirty, editorLanguage, form, idTouched, savedForm, user]);

  useEffect(() => {
    if (dirty || busy) {
      window.addEventListener("beforeunload", warnBeforeUnload);
    } else {
      window.removeEventListener("beforeunload", warnBeforeUnload);
    }
    return () => {
      if (!editorDrafts.has(user)) {
        window.removeEventListener("beforeunload", warnBeforeUnload);
      }
    };
  }, [busy, dirty, user]);

  const stats = useMemo(
    () => ({
      total: essays.length,
      published: essays.filter((essay) => essay.status === "published").length,
      draft: essays.filter((essay) => essay.status !== "published").length,
      englishReady: new Set(
        essays.filter(hasEnglishTranslation).map((essay) => essay.id),
      ),
    }),
    [essays],
  );

  const filteredEssays = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return essays.filter((essay) => {
      const english = normalizeTranslations(essay).en;
      const statusMatch =
        statusFilter === "all" || (essay.status || "draft") === statusFilter;
      const searchMatch =
        !needle ||
        [
          essay.title,
          english.title,
          essay.id,
          essay.excerpt,
          english.excerpt,
          ...(essay.categories || []),
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle));
      return statusMatch && searchMatch;
    });
  }, [essays, search, statusFilter]);

  const openManuscript = (essay) => {
    if (busy || (dirty && !confirmDiscard(language))) return;
    const next = essay ? manuscriptFields(essay) : createEmptyEssay();
    setForm(next);
    setSavedForm(next);
    setIdTouched(Boolean(essay));
    setEditorLanguage(essay && !nl ? "en" : "nl");
    setEditorVersion((current) => current + 1);
    setNotice("");
    setError("");
    setListMessage("");
    editorForm.current?.scrollIntoView({ block: "start" });
    editorForm.current?.focus({ preventScroll: true });
  };

  const currentText = editorLanguage === "en" ? form.translations.en : form;
  const editorHelp =
    editorLanguage === "en" ? t.admin.englishHelp : t.admin.dutchHelp;
  const editorStats = useMemo(
    () => getTextStats(currentText.body),
    [currentText.body],
  );
  const preview = useMemo(
    () => sanitizeHTML(currentText.body || `<p>${t.admin.noText}</p>`),
    [currentText.body, t.admin.noText],
  );

  const uploadEssayImage = async (file) => {
    const essayId = slugify(form.id || form.title || "draft");
    if (!essayId) throw new Error(t.admin.imageUploadError);
    const extension = file.name.includes(".")
      ? file.name.split(".").pop()
      : "jpg";
    const safeName = cleanStorageName(file.name || `image.${extension}`);
    const path = `essays/${essayId}/${Date.now()}-${safeName}`;
    const imageRef = storageRef(storage, path);
    await uploadBytes(imageRef, file, {
      contentType: file.type || "image/jpeg",
      customMetadata: {
        essayId,
        language: editorLanguage,
      },
    });
    return getDownloadURL(imageRef);
  };

  const setLocalizedField = (field, value) => {
    if (editorLanguage === "en") {
      setForm((current) => ({
        ...current,
        translations: {
          ...current.translations,
          en: {
            ...current.translations.en,
            [field]: value,
          },
        },
      }));
      return;
    }

    if (field === "title") {
      setForm((current) => ({
        ...current,
        title: value,
        id: !isEditing && !idTouched ? slugify(value) : current.id,
      }));
      return;
    }

    setForm((current) => ({ ...current, [field]: value }));
  };

  const toggleCategory = (category) => {
    setForm((current) => {
      const hasCategory = current.categories.includes(category);
      return {
        ...current,
        categories: hasCategory
          ? current.categories.filter((item) => item !== category)
          : [...current.categories, category],
      };
    });
  };

  const changeManuscript = async (action, id, original, write, onSuccess) => {
    if (busy) return;
    const conflict = new Error(
      original
        ? nl
          ? "Dit essay is intussen gewijzigd of verwijderd. Kopieer je wijzigingen en open de laatste versie opnieuw."
          : "This essay has changed or was deleted. Copy your edits and reopen the latest version."
        : nl
          ? "Dit webadres is al in gebruik. Kies een andere slug."
          : "This web address is already in use. Choose a different slug.",
    );
    setPending(action);
    setError("");
    setNotice("");
    setListMessage("");
    try {
      const ref = doc(db, "essays", id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (original) {
          if (!snapshot.exists()) throw conflict;
          const current = manuscriptFields({ ...snapshot.data(), id });
          if (!sameManuscript(original, current)) throw conflict;
        } else if (snapshot.exists()) {
          throw conflict;
        }
        write(transaction, ref);
      });
      onSuccess();
    } catch (err) {
      if (err !== conflict) console.error("Essay operation failed:", err);
      const message =
        err === conflict ? conflict.message : t.admin[`${action}Error`];
      if (action === "save") setError(message);
      else setListMessage(message);
    } finally {
      setPending("");
    }
  };

  const saveEssay = (e) => {
    e.preventDefault();
    if (busy) return;
    const id = isEditing ? form.id : slugify(form.id || form.title);
    if (!id || !form.title.trim()) {
      setEditorLanguage("nl");
      setNotice("");
      setError(t.admin.required);
      editorForm.current?.scrollIntoView({ block: "start" });
      return;
    }

    const en = {
      title: form.translations.en.title.trim(),
      excerpt: form.translations.en.excerpt.trim(),
      body: sanitizeHTML(form.translations.en.body),
    };
    const payload = {
      ...form,
      id,
      title: form.title.trim(),
      excerpt: form.excerpt.trim(),
      body: sanitizeHTML(form.body),
      translations: { en },
      titleEn: en.title,
      excerptEn: en.excerpt,
      bodyEn: en.body,
      updatedAt: serverTimestamp(),
    };
    if (!isEditing) payload.createdAt = serverTimestamp();

    return changeManuscript(
      "save",
      id,
      isEditing ? savedForm : null,
      (transaction, ref) => transaction.set(ref, payload, { merge: true }),
      () => {
        const saved = manuscriptFields(payload);
        // A save may finish after the author has navigated away.
        if (editorDrafts.get(user)?.form === form) clearEditorDraft(user);
        setForm(saved);
        setSavedForm(saved);
        setIdTouched(true);
        setNotice(t.admin.saved);
      },
    );
  };

  const updateStatus = (essay, status) => {
    const active = isEditing && form.id === essay.id;
    if (active && dirty) return;
    return changeManuscript(
      "status",
      essay.id,
      active ? savedForm : manuscriptFields(essay),
      (transaction, ref) =>
        transaction.update(ref, { status, updatedAt: serverTimestamp() }),
      () => {
        setListMessage(
          status === "published" ? t.admin.published : t.admin.drafted,
        );
        if (active) {
          const saved = { ...form, status };
          setForm(saved);
          setSavedForm(saved);
        }
      },
    );
  };

  const removeEssay = (essay) => {
    const active = isEditing && form.id === essay.id;
    if (busy || (active && dirty)) return;
    if (!window.confirm(t.admin.removeConfirm(essay.title || essay.id))) return;
    return changeManuscript(
      "remove",
      essay.id,
      active ? savedForm : manuscriptFields(essay),
      (transaction, ref) => transaction.delete(ref),
      () => {
        if (active) openManuscript();
        setListMessage(t.admin.removed);
      },
    );
  };

  const saveButton = (
    <button
      type="submit"
      disabled={busy}
      aria-keyshortcuts="Control+s Meta+s"
      className="inline-flex shrink-0 items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-paper transition hover:bg-ink disabled:opacity-60"
    >
      <Save size={17} />
      {saving ? t.actions.saving : t.actions.save}
    </button>
  );
  const editorStatus = uploading
    ? nl
      ? "Afbeelding uploaden…"
      : "Uploading image…"
    : saving
      ? t.actions.saving
      : dirty
        ? nl
          ? "Niet opgeslagen"
          : "Unsaved changes"
        : notice;

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="inline-flex items-center gap-2 text-sm font-medium text-accent">
            <ShieldCheck size={16} />
            {t.admin.eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold text-ink">
            {t.admin.title}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => openManuscript()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-paper transition hover:bg-ink disabled:opacity-50"
          >
            <Plus size={17} />
            {t.actions.newEssay}
          </button>
          <button
            onClick={onSignOut}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-md border border-line bg-wash px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-red-300/40 hover:text-red-300 disabled:opacity-50"
          >
            <LogOut size={17} />
            {t.actions.signOut}
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminStat label={t.admin.total} value={stats.total} />
        <AdminStat label={t.admin.live} value={stats.published} tone="green" />
        <AdminStat label={t.admin.draft} value={stats.draft} tone="amber" />
        <AdminStat
          label={t.admin.englishReady}
          value={stats.englishReady.size}
          tone="blue"
        />
      </div>

      {syncError && (
        <p
          role="alert"
          className="mb-5 rounded-md border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-sm text-amber-200"
        >
          {syncError}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(320px,0.82fr)_minmax(0,1.35fr)]">
        <aside className="min-w-0 rounded-lg border border-line bg-surface p-4 lg:sticky lg:top-24">
          <div className="space-y-3">
            <label className="relative block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                size={17}
              />
              <input
                className="field pl-10"
                type="search"
                aria-label={t.admin.search}
                placeholder={t.admin.search}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                ["all", t.admin.all],
                ["published", t.admin.live],
                ["draft", t.admin.draft],
              ].map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={cx(
                    "rounded-md border px-1 py-2 text-xs transition sm:text-sm",
                    statusFilter === value
                      ? "border-accent/30 bg-accent/10 text-accent"
                      : "border-line bg-wash text-muted hover:border-accent/30",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {listMessage && (
            <p role="status" className="mt-3 text-sm text-ink">
              {listMessage}
            </p>
          )}
          <div className="mt-4 max-h-[40dvh] space-y-2 overflow-y-auto pr-1 [overflow-wrap:anywhere] lg:max-h-[max(12rem,calc(100dvh-18rem))]">
            {loading && (
              <p className="p-3 text-sm text-muted">{t.firebase.loading}</p>
            )}
            {!loading && !syncError && filteredEssays.length === 0 && (
              <p className="rounded-md border border-line bg-wash p-4 text-sm text-muted">
                {t.admin.noEssays}
              </p>
            )}
            {filteredEssays.map((essay) => {
              const label =
                (!nl && normalizeTranslations(essay).en.title) || essay.title;
              const englishReady = stats.englishReady.has(essay.id);
              const selected = isEditing && form.id === essay.id;
              const locked = selected && dirty;
              const lockReason = locked
                ? nl
                  ? "Sla eerst je wijzigingen op."
                  : "Save your edits first."
                : undefined;
              return (
                <div
                  key={essay.id}
                  className={cx(
                    "rounded-md border p-3 transition",
                    selected
                      ? "border-accent/30 bg-accent/10"
                      : "border-line bg-wash hover:border-line",
                  )}
                >
                  <button
                    onClick={() => openManuscript(essay)}
                    disabled={busy}
                    aria-current={selected ? "true" : undefined}
                    className="block w-full text-left disabled:opacity-50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-semibold leading-snug text-ink">
                          {label || t.admin.untitled}
                        </h3>
                        <p className="mt-1 text-xs text-muted">{essay.id}</p>
                      </div>
                      <StatusBadge status={essay.status} language={language} />
                    </div>
                    <p className="mt-2 text-xs text-muted">
                      {formatDate(essay.date, language)}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="rounded border border-slate-400/20 bg-wash px-2 py-1 text-[11px] font-semibold text-muted">
                        NL
                      </span>
                      <span
                        className={cx(
                          "rounded border px-2 py-1 text-[11px] font-semibold",
                          englishReady
                            ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-300"
                            : "border-amber-300/25 bg-amber-300/10 text-amber-200",
                        )}
                      >
                        {englishReady ? "EN" : t.admin.translationMissing}
                      </span>
                    </div>
                  </button>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openManuscript(essay)}
                      disabled={busy}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-ink hover:border-accent/30 disabled:opacity-50"
                    >
                      <Pencil size={13} />
                      {t.actions.edit}
                    </button>
                    <button
                      type="button"
                      disabled={busy || locked}
                      title={lockReason}
                      onClick={() =>
                        updateStatus(
                          essay,
                          essay.status === "published" ? "draft" : "published",
                        )
                      }
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-ink hover:border-emerald-300/35 disabled:opacity-50"
                    >
                      <CheckCircle2 size={13} />
                      {essay.status === "published"
                        ? t.actions.draft
                        : t.actions.publish}
                    </button>
                    <button
                      type="button"
                      disabled={busy || locked}
                      title={lockReason}
                      onClick={() => removeEssay(essay)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-red-300 hover:border-red-300/35 disabled:opacity-50"
                    >
                      <Trash2 size={13} />
                      {t.actions.remove}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        <form
          ref={editorForm}
          aria-labelledby="editor-heading"
          aria-busy={busy}
          inert={Boolean(pending)}
          tabIndex={-1}
          onSubmit={saveEssay}
          onKeyDown={(event) => {
            if (
              (event.ctrlKey || event.metaKey) &&
              event.key.toLowerCase() === "s"
            ) {
              event.preventDefault();
              if (!busy && !event.repeat) event.currentTarget.requestSubmit();
            }
          }}
          className="min-w-0 scroll-mt-24 rounded-lg border border-line bg-surface p-4 [overflow-wrap:anywhere] sm:p-5"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div className="min-w-0 flex-auto">
              <p className="text-sm text-muted">
                {isEditing ? t.admin.existingEssay : t.admin.newEssay}
              </p>
              <h2
                id="editor-heading"
                className="text-xl font-semibold text-ink"
              >
                {currentText.title || form.title || t.admin.workingTitle}
              </h2>
            </div>
            <span className="text-xs text-muted" role="status">
              {editorStatus}
            </span>
            {saveButton}
          </div>

          {error && (
            <p
              role="alert"
              className="mb-4 rounded-md border border-red-300/20 bg-red-300/10 px-3 py-2 text-sm text-red-300"
            >
              {error}
            </p>
          )}
          <div className="mb-5 flex flex-wrap gap-2">
            {[
              ["nl", t.admin.dutchVersion],
              ["en", t.admin.englishVersion],
            ].map(([code, label]) => (
              <button
                key={code}
                type="button"
                disabled={busy}
                aria-pressed={editorLanguage === code}
                onClick={() => setEditorLanguage(code)}
                className={cx(
                  "inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition disabled:opacity-50",
                  editorLanguage === code
                    ? "border-accent/30 bg-accent/10 text-accent"
                    : "border-line bg-wash text-muted hover:border-accent/30",
                )}
              >
                <Languages size={15} />
                {label}
              </button>
            ))}
          </div>
          <p className="mb-5 rounded-md border border-line bg-wash px-3 py-2 text-sm text-muted">
            {editorHelp}
          </p>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2">
              <span className="text-sm font-medium text-muted">
                {t.admin.titleLabel}
              </span>
              <input
                className="field"
                lang={editorLanguage}
                value={currentText.title}
                onChange={(e) => setLocalizedField("title", e.target.value)}
                placeholder={t.admin.titlePlaceholder}
                maxLength={240}
                required={editorLanguage === "nl"}
              />
            </label>
            <label className="space-y-2">
              <span className="text-sm font-medium text-muted">
                {t.admin.slugLabel}
              </span>
              <input
                className="field disabled:opacity-60"
                value={form.id}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  setIdTouched(true);
                  const id = e.target.value;
                  setForm((current) => ({ ...current, id }));
                }}
                onBlur={() => {
                  setForm((current) => ({
                    ...current,
                    id: slugify(current.id),
                  }));
                }}
                placeholder={t.admin.slugPlaceholder}
                disabled={isEditing || editorLanguage === "en"}
                maxLength={200}
                required
              />
            </label>
            <label className="space-y-2">
              <span className="text-sm font-medium text-muted">
                {t.admin.dateLabel}
              </span>
              <input
                type="date"
                className="field"
                value={form.date}
                onChange={(e) =>
                  setForm((current) => ({ ...current, date: e.target.value }))
                }
              />
            </label>
            <label className="space-y-2">
              <span className="text-sm font-medium text-muted">
                {t.admin.statusLabel}
              </span>
              <select
                className="field"
                value={form.status}
                onChange={(e) =>
                  setForm((current) => ({ ...current, status: e.target.value }))
                }
              >
                <option value="draft">{t.status.draft}</option>
                <option value="published">{t.status.published}</option>
              </select>
            </label>
            <label className="space-y-2 md:col-span-2">
              <span className="text-sm font-medium text-muted">
                {t.admin.excerptLabel}
              </span>
              <textarea
                className="field min-h-24 resize-y"
                lang={editorLanguage}
                value={currentText.excerpt}
                onChange={(e) => setLocalizedField("excerpt", e.target.value)}
                placeholder={t.admin.excerptPlaceholder}
                maxLength={500}
              />
            </label>
          </div>

          <div className="mt-5">
            <p className="mb-2 text-sm font-medium text-muted">
              {t.admin.categoriesLabel}
            </p>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((category) => {
                const active = form.categories.includes(category);
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleCategory(category)}
                    className={cx(
                      "rounded-md border px-3 py-2 text-sm transition",
                      active
                        ? "border-accent/30 bg-accent/10 text-accent"
                        : "border-line bg-wash text-muted hover:border-accent/30",
                    )}
                  >
                    {categoryLabels[language][category] || category}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-muted">
                {t.admin.bodyLabel}
              </p>
              <div className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-line bg-wash px-2.5 py-1.5 text-xs text-muted">
                <FileText size={13} />
                <span>{t.admin.textStats}</span>
                <span>{t.admin.wordCount(editorStats.words)}</span>
                <span>{t.admin.readingTime(editorStats.minutes)}</span>
              </div>
            </div>
            <Suspense
              fallback={
                <p className="py-12 text-sm text-muted" role="status">
                  {language === "nl"
                    ? "Schrijfomgeving laden…"
                    : "Loading editor…"}
                </p>
              }
            >
              <TipTapEditor
                key={`${savedForm.id || "draft"}:${editorVersion}:${editorLanguage}`}
                value={currentText.body}
                onChange={(val) => setLocalizedField("body", val)}
                language={language}
                contentLanguage={editorLanguage}
                onUploadImage={uploadEssayImage}
                onUploadingChange={setUploading}
              />
            </Suspense>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            <span
              className={cx(
                "min-w-0 flex-1 text-sm",
                error ? "text-red-300" : "text-muted",
              )}
            >
              {error || editorStatus}
            </span>
            {saveButton}
          </div>
          <div className="mt-6 rounded-lg border border-line bg-surface p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-medium text-muted">
              <FileText size={16} />
              {t.admin.preview}
            </div>
            <div
              lang={editorLanguage}
              className="prose prose-editorial max-w-none overflow-x-auto prose-headings:text-ink prose-a:text-accent"
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          </div>
        </form>
      </div>

      <div className="mt-6 grid gap-5 [overflow-wrap:anywhere] xl:grid-cols-2">
        <AdminFeedbackInbox language={language} />
        <AdminCommentsPanel language={language} />
        <AdminClarusLogsPanel language={language} />
      </div>
    </section>
  );
}

function AdminStat({ label, value, tone = "blue" }) {
  const toneClass =
    tone === "green"
      ? "text-emerald-300 border-emerald-300/20 bg-emerald-300/8"
      : tone === "amber"
        ? "text-amber-200 border-amber-300/20 bg-amber-300/8"
        : tone === "red"
          ? "text-red-300 border-red-300/20 bg-red-300/8"
          : "text-accent border-accent/30 bg-accent/10";

  return (
    <div
      className={cx(
        "min-w-0 rounded-lg border p-3 [overflow-wrap:anywhere] sm:p-4",
        toneClass,
      )}
    >
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-ink">{value}</p>
    </div>
  );
}
