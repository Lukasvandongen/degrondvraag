import { Analytics } from "@vercel/analytics/react";
import {
  createContext,
  lazy,
  useContext,
  useLayoutEffect,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BrowserRouter as Router,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Link2,
  List,
  Type,
  ChevronDown,
  Menu,
  BookOpen,
  LogOut,
  MessageSquare,
  RefreshCcw,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import QuestionField from "./QuestionField";
import {
  changeFilters,
  fold,
  getPreference,
  highlightedParts,
  matchesEssay,
  readingPercent,
  savedEssays,
  savePreference,
  searchExcerpt,
  searchTerms,
} from "./library";
import {
  app,
  db,
  LANGUAGES,
  CATEGORIES,
  categoryLabels,
  usePageMeta,
  getTextStats,
  sanitizeHTML,
  textFromHTML,
  toPlainMeta,
  slugify,
  countWords,
  normalizeTranslations,
  hasEnglishTranslation,
  formatDate,
  formatStoredDate,
  cx,
  useEssays,
} from "./publication";
import { copy } from "./copy";
import { confirmAdminSignOut } from "./adminDrafts";
const AdminPage = lazy(() => import("./AdminPage"));

const ChatPanel = lazy(() => import("./ChatPanel"));

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signOut,
} from "firebase/auth";

const prepareEssayContent = (html = "") => {
  const safeHTML = sanitizeHTML(html);
  const container = document.createElement("div");
  container.innerHTML = safeHTML;
  // Earlier manuscripts used a bold first line followed by a hard break.
  // Lift only that pattern into the outline without editing the saved HTML.
  for (const paragraph of container.querySelectorAll("p")) {
    const first = paragraph.firstElementChild;
    if (
      !first?.matches("strong,b") ||
      first.nextSibling?.nodeName !== "BR" ||
      paragraph.firstChild !== first ||
      !first.textContent.trim() ||
      first.textContent.length > 140
    )
      continue;
    const heading = document.createElement("h2");
    heading.textContent = first.textContent;
    paragraph.before(heading);
    first.nextSibling.remove();
    first.remove();
    if (!paragraph.hasChildNodes()) paragraph.remove();
  }
  const usedIds = new Set([
    "main-content",
    "primary-navigation",
    "essay-contents",
  ]);
  const outline = [];

  container.querySelectorAll("h1, h2, h3").forEach((heading, index) => {
    const text = heading.textContent?.replace(/\s+/g, " ").trim();
    if (!text) return;

    const base = slugify(text) || `section-${index + 1}`;
    let id = base;
    let counter = 2;
    while (usedIds.has(id)) {
      id = `${base}-${counter}`;
      counter += 1;
    }

    usedIds.add(id);
    heading.id = id;
    heading.tabIndex = -1;
    outline.push({
      id,
      text,
      level: heading.tagName === "H3" ? 3 : 2,
    });
  });

  return {
    markup: { __html: container.innerHTML },
    opening: fold(container.textContent.trim().replace(/\s+/g, " ")),
    outline,
  };
};

function localizeEssay(essay, language) {
  const translated = language === "en" && hasEnglishTranslation(essay);
  const source = translated ? normalizeTranslations(essay).en : essay;
  const contentLanguage = translated ? "en" : "nl";
  return {
    ...essay,
    displayTitle: source.title?.trim() || copy[contentLanguage].essays.untitled,
    displayExcerpt: source.excerpt?.trim() || "",
    displayBody: source.body || "",
    contentLanguage,
    hasRequestedLanguage: language === contentLanguage,
  };
}

function indexEssay(essay, language) {
  const entry = localizeEssay(essay, language);
  const bodyText = textFromHTML(entry.displayBody);
  const foldedBody = fold(bodyText);
  const categories = essay.categories || [];
  const labels = categories.map((id) => categoryLabels[language][id] || id);
  const { minutes, words } = countWords(bodyText);
  return {
    ...entry,
    categories,
    minutes,
    words,
    bodyText,
    foldedBody,
    displayExcerpt: entry.displayExcerpt || toPlainMeta(bodyText, 145),
    searchText:
      fold([entry.displayTitle, entry.displayExcerpt, ...labels].join(" ")) +
      " " +
      foldedBody,
  };
}

const buildClarusCorpus = (essays, language) =>
  essays
    .filter((essay) => essay.status === "published")
    .map((essay) => {
      const localized = localizeEssay(essay, language);
      if (!localized.hasRequestedLanguage || !localized.displayBody)
        return null;

      return {
        id: essay.id,
        title: localized.displayTitle,
        excerpt: localized.displayExcerpt,
        categories: (essay.categories || []).map(
          (category) => categoryLabels[language][category] || category,
        ),
        date: essay.date || "",
        path: `/essays/${essay.id}`,
        body: textFromHTML(localized.displayBody).slice(0, 2200),
      };
    })
    .filter(Boolean);

async function sha256(text) {
  const enc = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", enc);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function useLanguage() {
  const [params] = useSearchParams();
  const requested = params.get("lang");
  const [preferred, setPreferred] = useState(() =>
    getPreference("language") === "en" ? "en" : "nl",
  );
  const language =
    requested === "nl" || requested === "en" ? requested : preferred;
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.classList.add("dark");
    savePreference("language", language);
    setPreferred(language);
  }, [language]);

  const changeLanguage = (code) => {
    if (language === code) return;
    setPreferred(code);
    if (requested || location.hash || params.has("prompt")) {
      const next = new URLSearchParams(params);
      next.delete("lang");
      next.delete("prompt");
      navigate(
        { search: next.toString(), hash: "" },
        { state: location.state, replace: true },
      );
    }
  };
  return [language, changeLanguage];
}

const ReadingList = createContext(null);
const SAVED_KEY = "dgq:bookmarks";

function useReadingList() {
  const [ids, setIds] = useState(() => savedEssays(getPreference(SAVED_KEY)));
  const [temporary, setTemporary] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(null), 2300);
    return () => clearTimeout(timeout);
  }, [message]);
  useEffect(() => {
    const sync = (event) => {
      if (event.key === SAVED_KEY || event.key === null)
        setIds(savedEssays(event.newValue));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const toggle = (id) => {
    const next = new Set(ids);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setIds(next);
    const saved = savePreference(SAVED_KEY, JSON.stringify([...next]));
    setTemporary(!saved);
    setMessage({ added: next.has(id), temporary: !saved });
  };
  return { ids, toggle, temporary, message };
}

function ReadingNotice({ language }) {
  const { message } = useContext(ReadingList);
  const nl = language === "nl";
  return (
    <div role="status" className="reading-notice">
      {message && (
        <span>
          {message.added
            ? message.temporary
              ? nl
                ? "Bewaard voor deze sessie"
                : "Saved for this session"
              : nl
                ? "Toegevoegd aan je leeslijst"
                : "Saved to your reading list"
            : nl
              ? "Verwijderd uit je leeslijst"
              : "Removed from your reading list"}
          {message.added && (
            <Link to="/essays?saved=1">
              {nl ? "Bekijken" : "View"} <ArrowRight size={14} />
            </Link>
          )}
        </span>
      )}
    </div>
  );
}

function BookmarkButton({ essay, language }) {
  const { ids, toggle } = useContext(ReadingList);
  const active = ids.has(essay.id);
  const label =
    language === "nl"
      ? active
        ? "Verwijder uit leeslijst"
        : "Bewaar voor later"
      : active
        ? "Remove from reading list"
        : "Save for later";
  return (
    <button
      className="bookmark"
      onClick={() => toggle(essay.id)}
      title={label}
      aria-label={label + " · " + essay.displayTitle}
      aria-pressed={active}
    >
      <Bookmark
        size={18}
        strokeWidth={1.6}
        fill={active ? "currentColor" : "none"}
      />
    </button>
  );
}

// Lists arrive asynchronously. Remember the outgoing position before the
// DOM shrinks and restore only once the destination has rendered its rows.
const positions = new Map();

function RouteScroll() {
  const { pathname, key } = useLocation();
  const navigation = useNavigationType();
  const previousPath = useRef(null);
  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);
  useLayoutEffect(() => {
    if (previousPath.current !== pathname) {
      previousPath.current = pathname;
      const saved = navigation === "POP" ? positions.get(key) : undefined;
      window.scrollTo(0, saved || 0);
      if (navigation !== "POP")
        document.getElementById("main-content")?.focus({ preventScroll: true });
    }
    const remember = () => {
      positions.set(key, window.scrollY);
      if (positions.size > 60) positions.delete(positions.keys().next().value);
    };
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [key, pathname, navigation]);
  return null;
}

function useRestorePosition(loading) {
  const { key, state, hash } = useLocation();
  const navigation = useNavigationType();
  // Capture before the loading placeholder can clamp the scroll position.
  const saved = useMemo(
    () => (navigation === "POP" ? positions.get(key) : undefined),
    [key, navigation],
  );
  useLayoutEffect(() => {
    if (loading) return;
    if (saved != null) {
      window.scrollTo(0, saved);
    } else if (hash) {
      const section = document.getElementById(hash.slice(1));
      if (!section) return;
      const align = () => section.scrollIntoView();
      align();
      // Late text reflow and image dimensions can move an initial deep link.
      const observer = new ResizeObserver(align);
      observer.observe(section.parentElement);
      const stop = () => observer.disconnect();
      const timer = window.setTimeout(stop, 1800);
      const events = ["wheel", "touchstart", "keydown", "pointerdown"];
      events.forEach((name) =>
        window.addEventListener(name, stop, { passive: true }),
      );
      return () => {
        stop();
        clearTimeout(timer);
        events.forEach((name) => window.removeEventListener(name, stop));
      };
    } else if (state?.returnTo) {
      const link = document.getElementById("read-" + state.returnTo);
      link?.scrollIntoView({ block: "center" });
      link?.focus({ preventScroll: true });
    }
  }, [loading, saved, state, hash, key]);
}

function LanguageControl({ language, setLanguage }) {
  return (
    <div
      className="language-control"
      role="group"
      aria-label={copy[language].language.label}
    >
      {Object.keys(LANGUAGES).map((code) => (
        <button
          key={code}
          onClick={() => setLanguage(code)}
          aria-label={LANGUAGES[code]}
          aria-pressed={language === code}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function Header({ language, setLanguage, admin, onSignOut }) {
  const t = copy[language];
  const navigate = useNavigate();
  const header = useRef(null);
  const search = () => {
    setMenuOpen(false);
    if (location.pathname === "/essays") {
      document.getElementById("search-essays")?.focus();
    } else {
      navigate("/essays", { state: { search: true } });
    }
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const menuButton = useRef(null);
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    const close = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    const outside = (event) => {
      if (!header.current?.contains(event.target)) setMenuOpen(false);
    };
    if (menuOpen) {
      document.addEventListener("keydown", close);
      document.addEventListener("pointerdown", outside);
      document.addEventListener("focusin", outside);
    }
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [menuOpen]);
  return (
    <header className="site-header" ref={header}>
      <div className="site-header-inner">
        <Link
          to="/"
          className="wordmark"
          aria-label={"degrondvraag · " + t.nav.start}
        >
          degrondvraag
        </Link>
        <div className="header-controls">
          <button
            className="search-link"
            aria-label={t.essays.search}
            title={t.essays.search}
            onClick={search}
          >
            <Search size={18} strokeWidth={1.6} />
          </button>
          <LanguageControl language={language} setLanguage={setLanguage} />
          {admin && location.pathname !== "/admin" && (
            <button
              className="icon-button"
              onClick={onSignOut}
              aria-label={t.actions.signOut}
            >
              <LogOut size={17} />
            </button>
          )}
          <button
            ref={menuButton}
            className="menu-toggle icon-button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            aria-label={
              menuOpen
                ? language === "nl"
                  ? "Menu sluiten"
                  : "Close menu"
                : language === "nl"
                  ? "Menu openen"
                  : "Open menu"
            }
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        <nav
          id="primary-navigation"
          className={cx("primary-navigation", menuOpen && "is-open")}
          aria-label={language === "nl" ? "Hoofdnavigatie" : "Main navigation"}
        >
          {[
            ["/", t.nav.start],
            ["/essays", t.nav.essays],
            ["/clarus", t.nav.clarus],
            ["/over", t.nav.about],
          ].map(([path, label]) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              onClick={() => setMenuOpen(false)}
            >
              {label}
            </NavLink>
          ))}
          {admin && <NavLink to="/admin">{t.nav.admin}</NavLink>}
        </nav>
      </div>
    </header>
  );
}

function CategoryPills({ categories = [], language }) {
  return categories.length ? (
    <div className="category-labels">
      {categories.map((category) => (
        <span key={category}>
          {categoryLabels[language][category] || category}
        </span>
      ))}
    </div>
  ) : null;
}

function Marked({ text, terms }) {
  if (!terms.length) return text;
  return highlightedParts(text, terms).map((part, i) =>
    i % 2 ? <mark key={i}>{part}</mark> : part,
  );
}

function EssayTitle({ title, terms = [] }) {
  const split = title.indexOf(" - ");
  if (split < 1) return <Marked text={title} terms={terms} />;
  return (
    <>
      <Marked text={title.slice(0, split)} terms={terms} />
      <span className="subtitle">
        {" "}
        <Marked text={title.slice(split + 3)} terms={terms} />
      </span>
    </>
  );
}

function EssayRow({ essay, language, index, terms = [] }) {
  const location = useLocation();
  const Heading = location.pathname === "/" ? "h3" : "h2";
  return (
    <article className="essay-row">
      <Link
        id={"read-" + essay.id}
        to={"/essays/" + essay.id}
        state={{ archive: location.pathname + location.search }}
        className="essay-card"
        aria-labelledby={"title-" + essay.id}
      >
        <span className="essay-number" aria-hidden="true">
          {String(index + 1).padStart(2, "0")}
        </span>
        <div lang={essay.contentLanguage}>
          <Heading id={"title-" + essay.id}>
            <EssayTitle title={essay.displayTitle} terms={terms} />
          </Heading>
          <p className="essay-excerpt">
            <Marked text={searchExcerpt(essay, terms)} terms={terms} />
          </p>
        </div>
        <div className="essay-details">
          {!essay.hasRequestedLanguage && <span>In Dutch</span>}
          <CategoryPills categories={essay.categories} language={language} />
          <span>
            {formatDate(essay.date, language)}{" "}
            <span className="meta-separator">·</span>{" "}
            {copy[language].essays.readingTime(essay.minutes)}
          </span>
        </div>
        <ArrowUpRight size={22} strokeWidth={1.5} aria-hidden="true" />
      </Link>
      <BookmarkButton essay={essay} language={language} />
    </article>
  );
}

function EmptyState({ title, body, action }) {
  return (
    <div className="empty-state" role="status">
      <BookOpen size={26} strokeWidth={1.3} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

function HomePage({ language }) {
  const t = copy[language];
  const nl = language === "nl";
  usePageMeta(language, { title: t.home.title, description: t.home.intro });
  const { essays, loading, error } = useEssays(language);
  useRestorePosition(loading);
  const latest = useMemo(
    () => essays.slice(0, 3).map((essay) => indexEssay(essay, language)),
    [essays, language],
  );
  return (
    <div className="home-page page-width">
      <section className="night-hero" aria-labelledby="home-title">
        <h1 className="night-title" id="home-title">
          degrondvraag
        </h1>
        <div className="night-introduction">
          <p className="night-statement">
            {nl
              ? "Wat nemen we voor waar aan?"
              : "What do we take for granted?"}
          </p>
          <p className="night-description">
            {nl
              ? "Ik schrijf over geloof, moraal en bestaan. Waar komen mijn overtuigingen vandaan? En wanneer houden ze op te kloppen?"
              : "I write about faith, morality and existence. Where do my convictions come from? And when do they stop making sense?"}
          </p>
          <Link className="night-read" to="/essays">
            {nl ? "Lees de essays" : "Read the essays"}
            <ArrowRight size={20} strokeWidth={1.6} />
          </Link>
        </div>
        <QuestionField language={language} />
      </section>
      <section id="recent-essays" className="latest-section">
        <div className="section-heading">
          <h2>{nl ? "Recent geschreven" : "Recent writing"}</h2>
          <Link className="text-link" to="/essays">
            {nl ? "Volledig archief" : "Full archive"}
            {!loading && !error && (
              <span className="index-count">
                {String(essays.length).padStart(2, "0")}
              </span>
            )}
            <ArrowRight size={16} />
          </Link>
        </div>
        {loading ? (
          <SkeletonRows />
        ) : error ? (
          <ArchiveError language={language} error={error} />
        ) : latest.length ? (
          <div className="essay-grid">
            {latest.map((essay, index) => (
              <EssayRow
                key={essay.id}
                essay={essay}
                index={index}
                language={language}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            title={t.home.noPublishedTitle}
            body={
              nl
                ? "De eerste stukken verschijnen hier zodra ze klaar zijn."
                : "The first essays will appear here when they are ready."
            }
          />
        )}
      </section>
      <section className="home-bottom">
        <nav
          className="subject-index"
          aria-label={nl ? "Verken een onderwerp" : "Explore a subject"}
        >
          <h2>{nl ? "Onderwerpen" : "Subjects"}</h2>
          <div>
            {CATEGORIES.filter(
              (category) =>
                loading ||
                essays.some((essay) => essay.categories?.includes(category)),
            ).map((category) => (
              <Link
                key={category}
                to={"/essays?category=" + encodeURIComponent(category)}
              >
                {categoryLabels[language][category]}
                <span aria-hidden="true">↗</span>
              </Link>
            ))}
          </div>
        </nav>
        <div className="clarus-entry">
          <span className="entry-label">Clarus</span>
          <h2>
            {nl ? "Leg je vraag op tafel." : "Put your question on the table."}
          </h2>
          <p>
            {nl
              ? "Een gesprekspartner bij de essays. Voor een tegenargument, een ander perspectief of een plek om te beginnen."
              : "A companion to the essays. For a counterargument, another perspective or somewhere to begin."}
          </p>
          <Link className="text-link" to="/clarus">
            {nl ? "Open een gesprek" : "Open a conversation"}
            <ArrowRight size={17} />
          </Link>
        </div>
      </section>
    </div>
  );
}

function ArchiveError({ error, language }) {
  const t = copy[language];
  return (
    <EmptyState
      title={t.firebase.loadTitle}
      body={error}
      action={
        <button
          className="text-link mt-4"
          onClick={() => window.location.reload()}
        >
          <RefreshCcw size={14} /> {t.actions.refresh}
        </button>
      }
    />
  );
}

function SkeletonRows() {
  return (
    <div className="essay-grid" aria-hidden="true">
      {[0, 1, 2].map((item) => (
        <div key={item} className="skeleton-row animate-pulse">
          <div className="h-6 w-1/2 bg-wash" />
          <div className="mt-4 h-3 w-3/4 bg-wash" />
        </div>
      ))}
    </div>
  );
}

function EssaysOverviewPage({ language }) {
  const t = copy[language];
  const nl = language === "nl";
  usePageMeta(language, { title: t.essays.title, description: t.essays.intro });
  const { essays, loading, error } = useEssays(language);
  const { ids, temporary } = useContext(ReadingList);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const selectedCategory = CATEGORIES.includes(params.get("category"))
    ? params.get("category")
    : "all";
  const search = params.get("q") || "";
  const sort = params.get("sort") || "newest";
  const saved = params.get("saved") === "1";
  const update = (changes) =>
    setParams(changeFilters(params, changes), { replace: true });
  const index = useMemo(
    () => essays.map((essay) => indexEssay(essay, language)),
    [essays, language],
  );
  const terms = searchTerms(search);
  const savedCount = index.filter((entry) => ids.has(entry.id)).length;
  const results = index.filter(
    (entry) => (!saved || ids.has(entry.id)) && matchesEssay(entry, terms),
  );
  const filtered = results.filter(
    (entry) =>
      selectedCategory === "all" || entry.categories.includes(selectedCategory),
  );
  if (sort === "oldest") filtered.reverse();
  if (sort === "title")
    filtered.sort((a, b) =>
      a.displayTitle.localeCompare(b.displayTitle, language),
    );
  if (sort === "short") filtered.sort((a, b) => a.words - b.words);
  useRestorePosition(loading);
  const inputRef = useRef(null);
  useEffect(() => {
    if (location.state?.search)
      inputRef.current?.focus({ preventScroll: true });
  }, [location.state]);

  return (
    <section className="archive-page page-width">
      <div className="archive-heading">
        <h1>Essays</h1>
        <Link
          className="text-link"
          to={
            "/clarus?prompt=" +
            encodeURIComponent(t.essays.clarusShortcutPrompt)
          }
        >
          {nl ? "Laat Clarus je op weg helpen" : "Find an essay with Clarus"}{" "}
          <ArrowRight size={16} />
        </Link>
      </div>
      <div className="archive-tools">
        <label className="archive-search">
          <Search size={19} aria-hidden="true" />
          <input
            type="search"
            id="search-essays"
            ref={inputRef}
            autoComplete="off"
            aria-label={t.essays.search}
            placeholder={nl ? "Zoek in alle teksten…" : "Search all essays…"}
            value={search}
            onChange={(e) => update({ q: e.target.value })}
          />
        </label>
        <button
          className="archive-saved"
          aria-pressed={saved}
          onClick={() => update({ saved: saved ? null : "1" })}
        >
          <Bookmark size={16} fill={saved ? "currentColor" : "none"} />
          {nl ? "Bewaard" : "Saved"} <span>{savedCount}</span>
        </button>
        <label className="archive-sort">
          <span className="sr-only">{nl ? "Sorteer op" : "Sort by"}</span>
          <select
            value={sort}
            onChange={(e) => update({ sort: e.target.value })}
          >
            <option value="newest">
              {nl ? "Nieuwste eerst" : "Newest first"}
            </option>
            <option value="oldest">
              {nl ? "Oudste eerst" : "Oldest first"}
            </option>
            <option value="short">
              {nl ? "Kortste eerst" : "Shortest first"}
            </option>
            <option value="title">{nl ? "Titel A–Z" : "Title A–Z"}</option>
          </select>
          <ChevronDown size={16} />
        </label>
      </div>
      <div
        className="archive-filters"
        role="group"
        aria-label={nl ? "Filter op onderwerp" : "Filter by subject"}
      >
        {["all", ...CATEGORIES].map((category) => (
          <button
            key={category}
            aria-pressed={selectedCategory === category}
            onClick={() => update({ category })}
          >
            {category === "all"
              ? t.essays.all
              : categoryLabels[language][category]}
            <span>
              {category === "all"
                ? results.length
                : results.filter((e) => e.categories.includes(category)).length}
            </span>
          </button>
        ))}
      </div>
      <div className="archive-results">
        <span role="status">
          {loading
            ? t.firebase.loading
            : error
              ? ""
              : filtered.length +
                (filtered.length === 1 ? " essay" : " essays")}
          {saved &&
            !loading &&
            (temporary
              ? nl
                ? " · Alleen deze sessie"
                : " · This session only"
              : nl
                ? " · In deze browser"
                : " · In this browser")}
        </span>
        {(search || saved || selectedCategory !== "all") && (
          <button
            className="text-link"
            onClick={() => update({ q: "", category: "", saved: "" })}
          >
            {nl ? "Wis filters" : "Clear filters"} <X size={14} />
          </button>
        )}
      </div>
      {loading ? (
        <SkeletonRows />
      ) : error ? (
        <ArchiveError language={language} error={error} />
      ) : filtered.length ? (
        <div className="essay-grid">
          {filtered.map((essay, index) => (
            <EssayRow
              key={essay.id}
              essay={essay}
              terms={terms}
              index={index}
              language={language}
            />
          ))}
        </div>
      ) : saved && !savedCount ? (
        <EmptyState
          title={nl ? "Je leeslijst is nog leeg" : "Your reading list is empty"}
          body={
            nl
              ? "Gebruik het bladwijzericoon bij een essay om het in deze browser te bewaren."
              : "Use the bookmark beside an essay to keep it in this browser."
          }
          action={
            <Link className="text-link mt-4" to="/essays">
              {t.actions.allEssays} <ArrowRight size={16} />
            </Link>
          }
        />
      ) : (
        <EmptyState
          title={t.essays.emptyTitle}
          body={
            nl
              ? "Probeer een ander zoekwoord of kies een ander onderwerp."
              : "Try another search term or choose a different subject."
          }
        />
      )}
    </section>
  );
}

function ReaderTools({
  essay,
  language,
  contentRef,
  outline,
  onAsk,
  large,
  onResize,
}) {
  const nl = language === "nl";
  const t = copy[language];
  const location = useLocation();
  const [progress, setProgress] = useState(0);
  const [pinned, setPinned] = useState(false);
  const [active, setActive] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState("");
  const toggle = useRef(null);
  const nav = useRef(null);
  const bar = useRef(null);
  const back = location.state?.archive || "/essays";
  const sizeLabel = nl ? "Grotere tekst" : "Larger text";
  const copyLabel = nl ? "Kopieer link" : "Copy link";
  const contents = nl ? "Inhoud" : "Contents";

  useEffect(() => {
    const article = contentRef.current;
    const toolbar = bar.current;
    const headings = outline
      .map(({ id }) => document.getElementById(id))
      .filter(Boolean);
    let frame = 0;
    const update = () => {
      frame = 0;
      const { top, bottom } = article.getBoundingClientRect();
      const offset = toolbar.offsetHeight + 20;
      setPinned(toolbar.parentElement.getBoundingClientRect().top <= 0);
      const percent = readingPercent(top, bottom, window.innerHeight, offset);
      setProgress(percent);
      const current = headings.findLast(
        (h) => h.getBoundingClientRect().top <= offset + 45,
      );
      setActive(percent === 100 ? headings.at(-1)?.id : current?.id);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(article);
    observer.observe(toolbar);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [contentRef, outline]);

  useEffect(() => {
    if (!expanded) return;
    const outside = (e) => {
      if (
        !nav.current?.contains(e.target) &&
        !toggle.current?.contains(e.target)
      )
        setExpanded(false);
    };
    const escape = (e) => {
      if (e.key === "Escape") {
        setExpanded(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("focusin", outside);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("pointerdown", outside);
    };
  }, [expanded]);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 2400);
    return () => clearTimeout(timeout);
  }, [notice]);

  const copyLink = async () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("lang", language);
      await navigator.clipboard.writeText(url.href);
      setNotice("success");
    } catch {
      setNotice("error");
    }
  };

  return (
    <div className="reader-slot">
      <div className={cx("reader-tools", pinned && "is-pinned")} ref={bar}>
        <div className="reader-actions page-width">
          <Link
            className="reader-back"
            to={back}
            state={{ returnTo: essay.id }}
            aria-label={t.actions.back}
          >
            <ArrowLeft size={18} />
            <span>{back === "/" ? t.nav.start : t.nav.essays}</span>
          </Link>
          <span
            className="reader-percent"
            aria-label={t.essays.progress(progress)}
          >
            {progress}%
          </span>
          {outline.length > 0 && (
            <>
              <button
                ref={toggle}
                aria-expanded={expanded}
                aria-controls="essay-contents"
                title={contents}
                aria-label={contents}
                onClick={() => setExpanded(!expanded)}
              >
                <List size={19} />
                <span>{contents}</span>
              </button>
              {expanded && (
                <nav
                  className="reader-outline"
                  ref={nav}
                  id="essay-contents"
                  aria-label={contents}
                >
                  <ol>
                    {outline.map((item) => (
                      <li
                        key={item.id}
                        className={item.level === 3 ? "pl-4" : ""}
                      >
                        <Link
                          to={{ search: location.search, hash: "#" + item.id }}
                          state={location.state}
                          replace
                          aria-current={
                            active === item.id ? "location" : undefined
                          }
                          onClick={() => {
                            setExpanded(false);
                            document
                              .getElementById(item.id)
                              ?.focus({ preventScroll: true });
                          }}
                        >
                          {item.text}
                        </Link>
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
            </>
          )}
          <button
            aria-pressed={large}
            onClick={onResize}
            aria-label={sizeLabel}
            title={sizeLabel}
          >
            <Type size={18} />
          </button>
          <BookmarkButton essay={essay} language={language} />
          <button onClick={copyLink} aria-label={copyLabel} title={copyLabel}>
            {notice === "success" ? <Check size={18} /> : <Link2 size={18} />}
          </button>
          <button
            className="reader-ask"
            onClick={onAsk}
            aria-label={t.actions.askClarus}
            title={t.actions.askClarus}
          >
            <MessageSquare size={17} />
            <span>{t.actions.askClarus}</span>
          </button>
          {notice && (
            <span className="reader-notice" role="status">
              {notice === "success"
                ? nl
                  ? "Link gekopieerd"
                  : "Link copied"
                : nl
                  ? "Kopieer de link uit de adresbalk."
                  : "Copy the link from the address bar."}
            </span>
          )}
        </div>
        <div
          className="reading-progress-line"
          style={{ transform: "scaleX(" + progress / 100 + ")" }}
        />
      </div>
    </div>
  );
}

function EssayPage({ language }) {
  const { id } = useParams();
  return <Reader key={id} id={id} language={language} />;
}

function Reader({ language, id }) {
  const t = copy[language];
  const [essay, setEssay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [large, setLarge] = useState(
    () => getPreference("dgq:text") === "large",
  );
  const contentRef = useRef(null);
  const readingAnchor = useRef(null);
  useLayoutEffect(() => {
    const anchor = readingAnchor.current;
    if (!anchor) return;
    readingAnchor.current = null;
    const article = contentRef.current;
    const restore = () => {
      const element = article.children[anchor.index];
      if (!element) return;
      const rect = element.getBoundingClientRect();
      window.scrollBy(
        0,
        rect.top + rect.height * anchor.fraction - anchor.line,
      );
    };
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(article);
    const stop = setTimeout(() => observer.disconnect(), 500);
    return () => {
      observer.disconnect();
      clearTimeout(stop);
    };
  }, [large]);
  const localized = useMemo(
    () => (essay ? localizeEssay(essay, language) : null),
    [essay, language],
  );
  const content = useMemo(
    () => prepareEssayContent(localized?.displayBody),
    [localized?.displayBody],
  );
  const readingStats = useMemo(
    () => getTextStats(localized?.displayBody),
    [localized?.displayBody],
  );
  useRestorePosition(loading);

  usePageMeta(language, {
    title: localized?.displayTitle || t.essays.title,
    description: localized?.displayExcerpt || t.essays.intro,
    type: "article",
  });

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, "essays", id))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists() && snap.data().status === "published") {
          setEssay({ ...snap.data(), id: snap.id });
        } else setError("unavailableBody");
      })
      .catch(() => {
        if (!cancelled) setError("fetchError");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading)
    return (
      <div
        className="reader-column py-16"
        role="status"
        aria-label={t.firebase.loading}
      >
        <div className="h-5 w-32 animate-pulse bg-wash" />
        <div className="mt-8 h-12 w-3/4 animate-pulse bg-wash" />
        <div className="mt-8 h-4 animate-pulse bg-wash" />
      </div>
    );

  if (!essay)
    return (
      <section className="reader-column py-16">
        <EmptyState
          title={t.essays.unavailableTitle}
          body={t.essays[error]}
          action={
            <Link className="text-link mt-5" to="/essays">
              <ArrowLeft size={16} /> {t.actions.backToEssays}
            </Link>
          }
        />
      </section>
    );

  const { displayTitle, displayBody, displayExcerpt, contentLanguage } =
    localized;
  const showIntro =
    displayExcerpt && !content.opening.startsWith(fold(displayExcerpt));
  const toggleSize = () => {
    const line = 88;
    const article = contentRef.current;
    if (article.getBoundingClientRect().top < line) {
      const index = Array.from(article.children).findIndex(
        (el) => el.getBoundingClientRect().bottom > line,
      );
      if (index >= 0) {
        const rect = article.children[index].getBoundingClientRect();
        readingAnchor.current =
          rect.top >= line - 24
            ? { index, line: rect.top, fraction: 0 }
            : { index, line, fraction: (line - rect.top) / (rect.height || 1) };
      }
    }
    savePreference("dgq:text", large ? "normal" : "large");
    setLarge(!large);
  };

  return (
    <div className="reader">
      <ReaderTools
        essay={localized}
        language={language}
        contentRef={contentRef}
        outline={content.outline}
        onAsk={() => setChatOpen(true)}
        large={large}
        onResize={toggleSize}
      />
      <div className="reader-column">
        <article className={cx("essay-reading", large && "large-type")}>
          <header>
            <div className="reader-meta">
              <time dateTime={essay.date}>
                {formatDate(essay.date, language)}
              </time>
              <span>{t.essays.readingTime(readingStats.minutes)}</span>
              <CategoryPills
                categories={essay.categories}
                language={language}
              />
            </div>
            {!localized.hasRequestedLanguage && (
              <p className="text-sm text-muted mb-5">
                This essay is available in Dutch only.
              </p>
            )}
            <h1 lang={contentLanguage}>
              <EssayTitle title={displayTitle} />
            </h1>
            {showIntro && (
              <p className="reader-intro" lang={contentLanguage}>
                {displayExcerpt}
              </p>
            )}
          </header>
          <div
            lang={contentLanguage}
            ref={contentRef}
            className="prose prose-editorial max-w-none"
            dangerouslySetInnerHTML={content.markup}
          />
        </article>
        <div className="reader-end">
          <Likes articleId={essay.id} language={language} />
          <button className="text-link" onClick={() => setChatOpen(true)}>
            {language === "nl"
              ? "Bespreek dit essay met Clarus"
              : "Discuss with Clarus"}{" "}
            <ArrowRight size={17} />
          </button>
        </div>
        <Comments articleId={essay.id} language={language} />
      </div>
      {chatOpen && (
        <Suspense
          fallback={
            <div className="reader-notice" role="status">
              {language === "nl" ? "Gesprek laden…" : "Loading chat…"}
            </div>
          }
        >
          <ChatPanel
            key={language}
            essay={{ ...essay, title: displayTitle, body: displayBody }}
            language={language}
            onClose={() => setChatOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

function Likes({ articleId, language }) {
  const nl = language === "nl";
  const t = copy[language].likes;
  const [user, setUser] = useState(null);
  const [votes, setVotes] = useState(null);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => onAuthStateChanged(getAuth(app), setUser), []);

  useEffect(() => {
    const col = collection(db, "likes", articleId, "votes");
    return onSnapshot(
      col,
      (snap) => {
        const counts = { like: 0, dislike: 0, mine: null, uid: user?.uid };
        for (const item of snap.docs) {
          const { type } = item.data();
          if (type !== "like" && type !== "dislike") continue;
          counts[type]++;
          if (user?.uid === item.id) counts.mine = type;
        }
        setVotes(counts);
        setLoadError(false);
      },
      (err) => {
        console.error("Like sync failed:", err);
        setLoadError(true);
      },
    );
  }, [articleId, user, retry]);

  const ready = Boolean(user && votes?.uid === user.uid && !loadError);
  const castVote = async (type) => {
    if (!ready || pending) return;
    const ref = doc(db, "likes", articleId, "votes", user.uid);
    try {
      setPending(true);
      setSaveError(false);
      if (votes.mine === type) {
        await deleteDoc(ref);
      } else {
        await setDoc(ref, { type }, { merge: true });
      }
    } catch (err) {
      console.error("Vote failed:", err);
      setSaveError(true);
    } finally {
      setPending(false);
    }
  };

  if (loadError) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
        <span role="alert">{t.loadError}</span>
        <button
          className="text-link min-h-11 underline underline-offset-4"
          onClick={() => {
            setLoadError(false);
            setVotes(null);
            setRetry((key) => key + 1);
          }}
        >
          {nl ? "Opnieuw proberen" : "Try again"}
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={nl ? "Beoordeel dit essay" : "Rate this essay"}
      aria-busy={pending || !votes}
      className="-ml-2 flex flex-wrap items-center gap-2"
    >
      {[
        ["like", nl ? "Vind ik goed" : "Like"],
        ["dislike", nl ? "Vind ik niet goed" : "Dislike"],
      ].map(([type, label]) => {
        const Icon = type === "like" ? ThumbsUp : ThumbsDown;
        const active = ready && votes.mine === type;
        const hint = !user
          ? nl
            ? "Stemmen is tijdelijk niet beschikbaar"
            : "Voting is temporarily unavailable"
          : active
            ? nl
              ? "Stem intrekken"
              : "Remove vote"
            : label;
        return (
          <button
            key={type}
            type="button"
            onClick={() => castVote(type)}
            className={cx(
              "inline-flex min-h-11 items-center gap-2 px-2 text-sm tabular-nums transition-colors hover:text-white disabled:opacity-60",
              active ? "text-ink" : "text-muted",
            )}
            disabled={!ready || pending}
            title={hint}
            aria-label={votes ? `${label} · ${votes[type]}` : label}
            aria-pressed={active}
          >
            <Icon
              size={17}
              strokeWidth={1.6}
              fill={active ? "currentColor" : "none"}
            />
            {votes ? votes[type] : "–"}
          </button>
        );
      })}
      {saveError && (
        <span className="ml-2 text-sm text-muted" role="alert">
          {t.saveError}
        </span>
      )}
    </div>
  );
}

// A blocked storage API shouldn't break submission or its countdown.
function useSubmissionDelay(key, visible) {
  const sent = useRef(0);
  const [seconds, setSeconds] = useState(0);
  const checkDelay = useCallback(() => {
    const now = Date.now();
    const stored = Number(getPreference(key));
    const last = Math.max(
      sent.current,
      stored > 0 && stored <= now ? stored : 0,
    );
    const remaining = last
      ? Math.max(0, Math.ceil((last + 60_000 - now) / 1000))
      : 0;
    setSeconds(remaining);
    return remaining > 0;
  }, [key]);

  useEffect(() => {
    if (!visible) return;
    checkDelay();
    const sync = (event) => {
      if (event.key === key) checkDelay();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [checkDelay, key, visible]);

  useEffect(() => {
    if (!visible || !seconds) return;
    const timer = window.setTimeout(checkDelay, 1000);
    return () => window.clearTimeout(timer);
  }, [checkDelay, seconds, visible]);

  const markSent = () => {
    sent.current = Date.now();
    savePreference(key, String(sent.current));
  };
  return { seconds, checkDelay, markSent };
}

const responseField =
  "block w-full rounded-none border-b border-[#40403e] bg-transparent py-3 text-base leading-7 text-ink transition-colors placeholder:text-muted focus:border-ink focus:outline-none";
const responseCount = (length, language) =>
  `${length.toLocaleString(language)} / ${(5000).toLocaleString(language)}`;

function Comments({ articleId, language }) {
  const nl = language === "nl";
  const { comments: t, actions } = copy[language];
  const [comments, setComments] = useState(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [text, setText] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [posted, setPosted] = useState(false);
  const toggleButton = useRef(null);
  const delay = useSubmissionDelay("dgq:lastComment", showForm);

  useEffect(() => {
    const qRef = query(
      collection(db, "comments"),
      where("articleId", "==", articleId),
      orderBy("createdAt", "desc"),
    );
    return onSnapshot(
      qRef,
      (snap) => {
        setComments(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
        setLoadError(false);
      },
      (err) => {
        console.error("Comment sync failed:", err);
        setLoadError(true);
      },
    );
  }, [articleId, retry]);

  useEffect(() => {
    if (posted) toggleButton.current?.focus({ preventScroll: true });
  }, [posted]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || honeypot) return;
    if (!name.trim() || !text.trim()) {
      const field = !name.trim() ? "author" : "response";
      setError(field);
      e.currentTarget.elements.namedItem(field)?.focus();
      return;
    }
    if (delay.checkDelay()) return;

    try {
      setSubmitting(true);
      setError("");
      const emailHash = email.trim()
        ? await sha256(email.trim().toLowerCase())
        : null;
      await addDoc(collection(db, "comments"), {
        articleId,
        name: name.trim().slice(0, 120),
        text: text.trim().slice(0, 5000),
        emailHash,
        createdAt: serverTimestamp(),
      });
      delay.markSent();
      setText("");
      setShowForm(false);
      setPosted(true);
    } catch (err) {
      console.error("Comment save failed:", err);
      setError("save");
    } finally {
      setSubmitting(false);
    }
  };

  const count = comments?.length;
  const title =
    loadError || comments === null
      ? t.title
      : count === 0
        ? nl
          ? "Nog geen reacties"
          : "No responses yet"
        : count === 1
          ? nl
            ? "1 reactie"
            : "1 response"
          : `${count.toLocaleString(language)} ${nl ? "reacties" : "responses"}`;
  const errors = {
    author: nl ? "Vul je naam in." : "Enter your name.",
    response: nl ? "Schrijf eerst je reactie." : "Write your response first.",
    save: t.saveError,
  };

  return (
    <section
      className="mt-4 border-t border-line pt-7"
      aria-labelledby="discussion-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="discussion-heading" className="text-2xl">
          {title}
        </h2>
        <button
          ref={toggleButton}
          type="button"
          onClick={() => {
            setShowForm(!showForm);
            setPosted(false);
            setError("");
          }}
          disabled={submitting}
          aria-expanded={showForm}
          aria-controls="response-form"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-ink hover:underline underline-offset-4"
        >
          {showForm ? actions.cancel : actions.reply}
          {showForm ? (
            <X size={17} />
          ) : (
            <MessageSquare size={16} strokeWidth={1.6} />
          )}
        </button>
      </div>
      {posted && (
        <p
          role="status"
          className="mt-3 flex items-center gap-2 text-sm text-ink"
        >
          <Check size={16} />{" "}
          {nl ? "Je reactie is geplaatst." : "Your response has been posted."}
        </p>
      )}

      <form
        id="response-form"
        hidden={!showForm}
        onSubmit={handleSubmit}
        className="mt-7 space-y-6 pb-3"
        aria-busy={submitting}
      >
        <div className="grid gap-6 sm:grid-cols-2">
          <label className="text-sm text-muted">
            {t.name}
            <input
              name="author"
              type="text"
              autoComplete="name"
              className={responseField}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
              readOnly={submitting}
              aria-invalid={error === "author"}
              aria-describedby={
                error === "author" ? "comment-error" : undefined
              }
              required
              maxLength={120}
            />
          </label>
          <label className="text-sm text-muted">
            {nl ? "E-mailadres (optioneel)" : "Email address (optional)"}
            <input
              name="email"
              autoComplete="email"
              type="email"
              className={responseField}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
              readOnly={submitting}
            />
          </label>
          <input
            type="text"
            className="hidden"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="comment-body" className="text-sm text-muted">
            {t.body}
          </label>
          <textarea
            id="comment-body"
            name="response"
            className={cx(responseField, "min-h-32 resize-y")}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError("");
            }}
            readOnly={submitting}
            required
            maxLength={5000}
            aria-invalid={error === "response"}
            aria-describedby={
              error === "response" ? "comment-error" : "comment-visibility"
            }
          />
          <div className="mt-3 flex justify-between gap-4 text-xs leading-5 text-muted">
            <p id="comment-visibility">
              {nl
                ? "Je naam en reactie zijn openbaar. Je e-mailadres blijft privé."
                : "Your name and response are public. Your email stays private."}
            </p>
            <span className="shrink-0 tabular-nums">
              {responseCount(text.length, language)}
            </span>
          </div>
        </div>
        {error && (
          <p id="comment-error" role="alert" className="text-sm text-ink">
            {errors[error]}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="submit"
            className="button-primary disabled:opacity-60"
            disabled={submitting || delay.seconds > 0}
          >
            {submitting
              ? actions.sending
              : nl
                ? "Reactie plaatsen"
                : "Post response"}
            <Send size={16} strokeWidth={1.6} />
          </button>
          {delay.seconds > 0 && (
            <p className="text-sm tabular-nums text-muted">
              {nl
                ? `Opnieuw reageren over ${delay.seconds} s`
                : `Respond again in ${delay.seconds} s`}
            </p>
          )}
        </div>
      </form>

      {loadError ? (
        <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-muted">
          <p role="alert">{t.loadError}</p>
          <button
            className="text-link min-h-11 underline underline-offset-4"
            onClick={() => {
              setLoadError(false);
              setRetry((key) => key + 1);
            }}
          >
            {nl ? "Opnieuw proberen" : "Try again"}
          </button>
        </div>
      ) : (
        !comments && (
          <p role="status" className="mt-4 text-sm text-muted">
            {nl ? "Reacties laden…" : "Loading responses…"}
          </p>
        )
      )}

      {count > 0 && (
        <ol className="mt-6 [overflow-wrap:anywhere]">
          {comments.map((comment) => (
            <li key={comment.id} className="border-t border-line py-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold text-ink">
                  {comment.name || (nl ? "Anoniem" : "Anonymous")}
                </p>
                <span className="text-xs text-muted">
                  {formatStoredDate(comment.createdAt, language)}
                </span>
              </div>
              <p
                className="mt-3 whitespace-pre-wrap text-[15px] leading-7 text-[#c8c8c5]"
                dir="auto"
              >
                {comment.text}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function FeedbackPage({ language }) {
  const nl = language === "nl";
  const t = copy[language].feedback;
  usePageMeta(language, {
    title: t.title,
    description: t.intro,
  });
  const [text, setText] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const delay = useSubmissionDelay("dgq:lastFeedback", !done);
  const result = useRef(null);
  const field = useRef(null);

  useEffect(() => {
    if (done) result.current?.focus();
  }, [done]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (honeypot || submitting) return;
    const value = text.trim();
    if (!value) {
      setError("required");
      field.current?.focus();
      return;
    }
    if (delay.checkDelay()) return;

    try {
      setSubmitting(true);
      setError("");
      await addDoc(collection(db, "feedback"), {
        text: value.slice(0, 5000),
        language,
        page: window.location.pathname,
        createdAt: serverTimestamp(),
        status: "new",
      });
      delay.markSent();
      setText("");
      setDone(true);
    } catch (err) {
      console.error("Feedback save failed:", err);
      setError("saveError");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="info-page mx-auto max-w-3xl px-5 pb-24 pt-12 sm:px-8 sm:pt-20">
      <h1>{t.title}</h1>
      {done ? (
        <div
          className="mt-10 border-t border-line pt-8"
          role="status"
          ref={result}
          tabIndex={-1}
        >
          <h2 className="flex items-center gap-3 text-2xl">
            <Check size={23} strokeWidth={1.5} /> {t.thanksTitle}
          </h2>
          <p className="mt-3 text-muted">{t.thanksBody}</p>
          <Link to="/essays" className="text-link mt-6 min-h-11">
            {copy[language].actions.readEssays} <ArrowRight size={17} />
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-5 max-w-xl text-base leading-7 text-muted">
            {nl
              ? "Een fout gevonden of een suggestie voor de site? Je hebt geen naam of e-mailadres nodig. Alleen de redactie kan je bericht lezen."
              : "Spotted a mistake or have a suggestion? No name or email is needed. Only the editors can read your message."}
          </p>
          <form
            onSubmit={handleSubmit}
            className="mt-10 border-t border-line pt-6"
            aria-busy={submitting}
          >
            <div className="flex items-baseline justify-between gap-4">
              <label htmlFor="feedback-message" className="text-sm font-medium">
                {nl ? "Je bericht" : "Your message"}
              </label>
              <span className="text-xs tabular-nums text-muted">
                {responseCount(text.length, language)}
              </span>
            </div>
            <textarea
              id="feedback-message"
              ref={field}
              className={cx(responseField, "mt-2 min-h-52 resize-y text-lg")}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError("");
              }}
              placeholder={nl ? "Wat kan er beter?" : "What could be improved?"}
              maxLength={5000}
              readOnly={submitting}
              aria-invalid={error === "required"}
              aria-describedby={error ? "feedback-error" : undefined}
              required
            />
            <input
              type="text"
              className="hidden"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
            {error && (
              <p
                id="feedback-error"
                role="alert"
                className="mt-4 text-sm text-ink"
              >
                {t[error]}
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <button
                type="submit"
                className="button-primary disabled:opacity-60"
                disabled={submitting || delay.seconds > 0}
              >
                {submitting ? t.sending : t.submit}
                <ArrowRight size={17} />
              </button>
              {delay.seconds > 0 && (
                <p className="text-sm tabular-nums text-muted">
                  {nl
                    ? `Opnieuw versturen over ${delay.seconds} s`
                    : `Send again in ${delay.seconds} s`}
                </p>
              )}
            </div>
          </form>
        </>
      )}
    </section>
  );
}

function ClarusPage({ language }) {
  const t = copy[language];
  const location = useLocation();
  const { essays, loading, error } = useEssays(language);
  const workspace = useRef(null);
  const [starterQuestion, setStarterQuestion] = useState("");
  const [starterQuestionKey, setStarterQuestionKey] = useState(0);
  const urlPrompt = useMemo(
    () => new URLSearchParams(location.search).get("prompt") || "",
    [location.search],
  );
  const corpus = useMemo(
    () => buildClarusCorpus(essays, language),
    [essays, language],
  );
  const corpusEssay = useMemo(
    () => ({
      id: "degrondvraag-archive",
      title:
        language === "en"
          ? "degrondvraag essay archive"
          : "het essayarchief van degrondvraag",
      body:
        corpus
          .map((essay) => `${essay.title}. ${essay.excerpt || ""}`)
          .join("\n\n") || "degrondvraag",
    }),
    [corpus, language],
  );

  usePageMeta(language, {
    title: t.clarus.title,
    description: t.clarus.intro,
  });

  const applyStarterQuestion = (prompt) => {
    setStarterQuestion(prompt);
    setStarterQuestionKey((current) => current + 1);
    if (window.matchMedia("(max-width: 767px)").matches) {
      workspace.current?.scrollIntoView({ block: "start" });
    }
  };

  const nl = language === "nl";
  return (
    <section className="clarus-page page-width">
      <div className="clarus-sidebar">
        <h1>
          {nl ? "In gesprek met " : "A conversation with "}
          <em>Clarus</em>
        </h1>
        <p className="clarus-intro">
          {nl
            ? "Welke tekst past bij je vraag? Clarus zoekt mee in het archief en helpt je de argumenten te onderzoeken."
            : "Which essay speaks to your question? Clarus searches the archive and helps you examine the arguments."}
        </p>
        {!!corpus.length && (
          <div className="clarus-starters">
            <h2>
              {nl ? "Waar wil je beginnen?" : "Where would you like to begin?"}
            </h2>
            {t.clarus.examples.map((example, index) => (
              <button
                key={example}
                onClick={() => applyStarterQuestion(example)}
              >
                <span className="essay-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span>{example}</span>
                <ArrowRight size={17} />
              </button>
            ))}
          </div>
        )}
        {!!corpus.length && (
          <details className="clarus-archive">
            <summary>
              {nl
                ? "Het archief achter het gesprek"
                : "The archive behind the conversation"}
              <span>{corpus.length}</span>
            </summary>
            <div>
              {corpus.map((essay) => (
                <Link key={essay.id} to={essay.path}>
                  {essay.title}
                  <ArrowRight size={14} />
                </Link>
              ))}
            </div>
          </details>
        )}
        <p className="clarus-footnote">
          {nl
            ? "Clarus is een AI en kan zich vergissen."
            : "Clarus uses AI and can make mistakes."}{" "}
          <Link to="/privacy">{nl ? "Meer hierover" : "Learn more"}</Link>
        </p>
      </div>
      <div className="clarus-workspace" ref={workspace}>
        {loading ? (
          <div className="chat-loading" role="status">
            <span className="eyebrow">Clarus</span>
            <p>{t.firebase.loading}</p>
            <div className="mt-8 h-20 animate-pulse bg-wash" />
          </div>
        ) : error ? (
          <ArchiveError language={language} error={error} />
        ) : corpus.length > 0 ? (
          <Suspense
            fallback={
              <div className="chat-loading" role="status">
                {nl ? "Gesprek laden…" : "Loading conversation…"}
              </div>
            }
          >
            <ChatPanel
              variant="embedded"
              essay={corpusEssay}
              essayCorpus={corpus}
              contextType="corpus"
              initialInput={starterQuestion || urlPrompt}
              initialInputKey={starterQuestionKey}
              language={language}
            />
          </Suspense>
        ) : (
          <EmptyState
            title={t.clarus.emptyTitle}
            body={
              nl
                ? "Zodra de eerste essays verschijnen, kun je hier verder denken met Clarus."
                : "Once the first essays are published, you can explore them here with Clarus."
            }
          />
        )}
      </div>
    </section>
  );
}

function InfoPage({ language, page }) {
  const t = copy[language];
  const title = t.pages[page + "Title"];
  const paragraphs = t.pages[page];
  const roadmap = page === "roadmap";
  usePageMeta(language, {
    title,
    description: roadmap ? t.pages.laterItems[0] : paragraphs[0],
  });
  return (
    <section
      className={cx(
        "info-page page-width py-14",
        roadmap ? "max-w-5xl" : "max-w-[690px]",
      )}
    >
      <h1>{title}</h1>
      {roadmap ? (
        <div className="roadmap">
          {["now", "later"].map((section) => (
            <section key={section}>
              <h2>{t.pages[section]}</h2>
              <ul>
                {t.pages[section + "Items"].map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="prose prose-editorial max-w-none">
          {paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      )}
      <div className="info-links">
        <Link className="text-link" to="/essays">
          {t.actions.readEssays} <ArrowRight size={17} />
        </Link>
        <Link className="text-link" to="/feedback">
          {t.nav.feedback} <ArrowUpRight size={16} />
        </Link>
      </div>
    </section>
  );
}

function NotFoundPage({ language }) {
  const t = copy[language];
  usePageMeta(language, {
    title: t.pages.notFoundTitle,
    description: t.pages.notFoundBody,
  });
  return (
    <section className="mx-auto max-w-3xl px-4 py-16 text-center">
      <EmptyState
        title={t.pages.notFoundTitle}
        body={t.pages.notFoundBody}
        action={
          <Link to="/essays" className="text-link mt-5">
            {t.actions.readEssays}
            <ArrowRight size={16} />
          </Link>
        }
      />
    </section>
  );
}

function Footer({ language }) {
  const t = copy[language].nav;
  return (
    <footer className="site-footer">
      <div className="page-width">
        <div className="footer-main">
          <Link to="/" className="wordmark">
            degrondvraag<span>.</span>
          </Link>
          <p>
            {language === "nl"
              ? "Een persoonlijk essayarchief."
              : "An independent essay archive."}
          </p>
          <Link to="/essays" className="text-link">
            {t.essays}
            <ArrowRight size={15} />
          </Link>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} degrondvraag</span>
          <nav
            aria-label={language === "nl" ? "Overige pagina’s" : "More pages"}
          >
            <Link to="/over">{t.about}</Link>
            <Link to="/feedback">{t.feedback}</Link>
            <Link to="/roadmap">{t.roadmap}</Link>
            <Link to="/privacy">Privacy</Link>
          </nav>
          <span>
            {language === "nl"
              ? "Geloof, moraal & bestaan."
              : "Faith, morality & existence."}
          </span>
        </div>
      </div>
    </footer>
  );
}

export default function App() {
  return (
    <Router>
      <Site />
    </Router>
  );
}

function Site() {
  const [language, setLanguage] = useLanguage();
  const readingList = useReadingList();
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    const auth = getAuth(app);
    let anonymousStarted = false;
    const unsub = onAuthStateChanged(auth, async (usr) => {
      if (!usr) {
        setAdmin(false);
        if (!anonymousStarted) {
          anonymousStarted = true;
          signInAnonymously(auth).catch((err) =>
            console.error("Anonymous sign-in failed:", err),
          );
        }
        return;
      }

      if (usr.isAnonymous) {
        setAdmin(false);
        return;
      }

      try {
        const token = await usr.getIdTokenResult();
        setAdmin(token?.claims?.admin === true || Boolean(usr.email));
      } catch {
        setAdmin(Boolean(usr.email));
      }
    });

    return unsub;
  }, []);

  const handleSignOut = async () => {
    if (!confirmAdminSignOut(language)) return;
    await signOut(getAuth(app));
    setAdmin(false);
  };

  return (
    <ReadingList.Provider value={readingList}>
      <RouteScroll />
      <div className="site-shell">
        <a href="#main-content" className="skip-link">
          {language === "nl" ? "Naar de inhoud" : "Skip to content"}
        </a>
        <Header
          language={language}
          setLanguage={setLanguage}
          admin={admin}
          onSignOut={handleSignOut}
        />
        <main id="main-content" tabIndex={-1}>
          <Routes>
            <Route path="/" element={<HomePage language={language} />} />
            <Route
              path="/essays"
              element={<EssaysOverviewPage language={language} />}
            />
            <Route
              path="/essays/:id"
              element={<EssayPage language={language} />}
            />
            <Route
              path="/over"
              element={<InfoPage page="about" language={language} />}
            />
            <Route
              path="/feedback"
              element={<FeedbackPage language={language} />}
            />
            <Route
              path="/clarus"
              element={<ClarusPage key={language} language={language} />}
            />
            <Route
              path="/roadmap"
              element={<InfoPage page="roadmap" language={language} />}
            />
            <Route
              path="/privacy"
              element={<InfoPage page="privacy" language={language} />}
            />
            <Route
              path="/admin"
              element={
                <Suspense
                  fallback={
                    <div className="page-width py-16" role="status">
                      {language === "nl" ? "Beheer laden…" : "Loading editor…"}
                    </div>
                  }
                >
                  <AdminPage
                    admin={admin}
                    language={language}
                    onSignOut={handleSignOut}
                    onLogin={() => setAdmin(true)}
                  />
                </Suspense>
              }
            />
            <Route path="*" element={<NotFoundPage language={language} />} />
          </Routes>
        </main>
        <Footer language={language} />
        <ReadingNotice language={language} />
      </div>
      <Analytics />
    </ReadingList.Provider>
  );
}
