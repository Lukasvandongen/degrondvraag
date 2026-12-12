import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import DOMPurify from "dompurify";
import { initializeApp } from "firebase/app";
import {
  collection,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { copy } from "./copy";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const LANGUAGES = {
  nl: "Nederlands",
  en: "English",
};

const CATEGORIES = [
  "geloof",
  "filosofie",
  "ethiek",
  "AI",
  "maatschappij",
  "wetenschap",
];

const categoryLabels = {
  nl: {
    geloof: "geloof",
    filosofie: "filosofie",
    ethiek: "ethiek",
    AI: "AI",
    maatschappij: "maatschappij",
    wetenschap: "wetenschap",
  },
  en: {
    geloof: "faith",
    filosofie: "philosophy",
    ethiek: "ethics",
    AI: "AI",
    maatschappij: "society",
    wetenschap: "science",
  },
};

const SITE_NAME = "degrondvraag";
const SITE_URL = "https://degrondvraag.com";
const DEFAULT_META = {
  nl: {
    title: SITE_NAME,
    description:
      "Persoonlijke essays over geloof, moraal en bestaan. Wat nemen we voor waar aan en waarom?",
  },
  en: {
    title: SITE_NAME,
    description:
      "Personal essays on faith, morality and existence. What do we take for granted and why?",
  },
};

const sanitizeHTML = (html = "") => DOMPurify.sanitize(html);

const textFromHTML = (html = "") => {
  const fragment = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true });
  for (const block of fragment.querySelectorAll(
    "p,div,br,hr,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th",
  )) {
    block.after(" ");
  }
  return (fragment.textContent || "")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
};

const toPlainMeta = (value = "", maxLength = 160) => {
  const normalized = String(value).replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const clipped = normalized.slice(0, maxLength - 3).replace(/\s+\S*$/, "");
  return `${clipped || normalized.slice(0, maxLength - 3)}...`;
};

const formatMetaTitle = (title) => {
  const cleanTitle = toPlainMeta(title, 70);
  if (!cleanTitle || cleanTitle.toLowerCase() === SITE_NAME) return SITE_NAME;
  return `${cleanTitle} | ${SITE_NAME}`;
};

function upsertMeta(attribute, key, content) {
  let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

function upsertCanonical(href) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

function usePageMeta(language, { title, description, type = "website" } = {}) {
  const location = useLocation();

  useEffect(() => {
    const defaults = DEFAULT_META[language] || DEFAULT_META.nl;
    const pageTitle = formatMetaTitle(title || defaults.title);
    const pageDescription = toPlainMeta(description || defaults.description);
    const canonical = `${SITE_URL}${location.pathname}`;

    document.title = pageTitle;
    upsertMeta("name", "description", pageDescription);
    upsertMeta("property", "og:title", pageTitle);
    upsertMeta("property", "og:description", pageDescription);
    upsertMeta("property", "og:type", type);
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:url", canonical);
    upsertMeta("name", "twitter:card", "summary");
    upsertMeta("name", "twitter:title", pageTitle);
    upsertMeta("name", "twitter:description", pageDescription);
    upsertCanonical(canonical);
  }, [description, language, location.pathname, title, type]);
}

const getTextStats = (html = "") => countWords(textFromHTML(html));

function countWords(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return {
    words,
    minutes: Math.max(1, Math.ceil(words / 220)),
  };
}

const slugify = (str = "") =>
  str
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");

const normalizeTranslations = (essay = {}) => ({
  en: {
    title:
      essay.translations?.en?.title || essay.titleEn || essay.title_en || "",
    excerpt:
      essay.translations?.en?.excerpt ||
      essay.excerptEn ||
      essay.excerpt_en ||
      "",
    body: essay.translations?.en?.body || essay.bodyEn || essay.body_en || "",
  },
});

function hasEnglishTranslation(essay) {
  const en = normalizeTranslations(essay).en;
  return Boolean(en.title.trim() && textFromHTML(en.body));
}

const formatDate = (value, language) => {
  if (!value) return language === "en" ? "No date" : "Geen datum";
  try {
    return new Intl.DateTimeFormat(language === "en" ? "en-GB" : "nl-NL", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  } catch {
    return value;
  }
};

const formatStoredDate = (value, language) => {
  if (!value) return "";
  const date =
    typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : "nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

function cx(...classes) {
  return classes.filter(Boolean).join(" ");
}

function useEssays(language, includeDrafts = false) {
  const t = copy[language].firebase;
  const [state, setState] = useState({
    essays: [],
    loading: true,
    error: "",
  });

  useEffect(() => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        setState((current) => ({
          ...current,
          loading: false,
          error: t.slow,
        }));
      }
    }, 4500);

    const qRef = includeDrafts
      ? query(collection(db, "essays"), orderBy("date", "desc"))
      : query(collection(db, "essays"), where("status", "==", "published"));
    const unsubscribe = onSnapshot(
      qRef,
      (snap) => {
        settled = true;
        window.clearTimeout(timeout);
        const essays = snap.docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .sort((a, b) =>
            String(b.date || "").localeCompare(String(a.date || "")),
          );
        setState({
          essays,
          loading: false,
          error: "",
        });
      },
      (err) => {
        settled = true;
        window.clearTimeout(timeout);
        console.error("Essay sync failed:", err);
        setState({
          essays: [],
          loading: false,
          error: t.error,
        });
      },
    );

    return () => {
      window.clearTimeout(timeout);
      unsubscribe();
    };
  }, [includeDrafts, t.error, t.slow]);

  return state;
}

export {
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
};
