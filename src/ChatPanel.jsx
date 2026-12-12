import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpLeft,
  Info,
  Plus,
  Square,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./ChatPanel.css";

// Keep the visible input limit and request history in sync with Clarus.
const QUESTION_LIMIT = 1800;
const HISTORY_LIMIT = 8;

const copy = {
  nl: {
    aria: "Gesprek met Clarus",
    about: "Over Clarus",
    back: "Terug naar het gesprek",
    indexed: (count) => count + (count === 1 ? " essay" : " essays"),
    newChat: "Nieuw gesprek",
    reset: "Dit gesprek wissen en opnieuw beginnen?",
    cancel: "Annuleren",
    close: "Sluiten",
    send: "Verstuur",
    stop: "Stop antwoord",
    stopped: "Antwoord gestopt.",
    failed: "Het antwoord kon niet worden geladen.",
    unavailable: "Clarus is nu niet bereikbaar. Probeer het later opnieuw.",
    retry: "Opnieuw proberen",
    tooLong: "Kort je vraag in om te versturen.",
    latest: "Naar het laatste bericht",
    you: "Jij",
    placeholder: "Vraag iets over dit essay…",
    corpusPlaceholder: "Stel je vraag…",
    loading: "Clarus denkt na…",
    intro: "Wat wil je uit dit essay halen?",
    corpusIntro: "Waar denk je over na?",
    corpusGuide:
      "Beschrijf een idee of twijfel. Ik zoek er een essay bij en vertel je waarom het past.",
    starters: [
      "Welke aanname ligt aan dit essay ten grondslag?",
      "Wat is het sterkste tegenargument?",
    ],
    scope:
      "Clarus is een AI die je helpt de essays te onderzoeken. Antwoorden kunnen fouten bevatten. Controleer een uitleg bij de oorspronkelijke tekst.",
    saved:
      "Afgeronde gesprekken bij dit essay blijven in deze browser bewaard. Met ‘Nieuw gesprek’ wis je de lokale versie.",
    temporary:
      "Als je deze pagina verlaat, verdwijnt dit gesprek uit het venster.",
    notice:
      "Gesprekken worden opgeslagen voor evaluatie. Deel geen gevoelige informatie.",
  },
  en: {
    aria: "Conversation with Clarus",
    about: "About Clarus",
    back: "Back to conversation",
    indexed: (count) => count + (count === 1 ? " essay" : " essays"),
    newChat: "New conversation",
    reset: "Clear this conversation and start over?",
    cancel: "Cancel",
    close: "Close",
    send: "Send",
    stop: "Stop response",
    stopped: "Response stopped.",
    failed: "The answer could not be loaded.",
    unavailable: "Clarus is unavailable. Please try again later.",
    retry: "Try again",
    tooLong: "Shorten your question to send it.",
    latest: "Jump to latest message",
    you: "You",
    placeholder: "Ask about this essay…",
    corpusPlaceholder: "Ask a question…",
    loading: "Clarus is thinking…",
    intro: "What would you like to explore?",
    corpusIntro: "What’s on your mind?",
    corpusGuide:
      "Describe an idea or a doubt. I’ll find an essay and explain how it relates to your question.",
    starters: [
      "What assumption underlies this essay?",
      "What is the strongest counterargument?",
    ],
    scope:
      "Clarus is an AI that helps you explore the essays. Answers can contain errors. Check explanations against the original text.",
    saved:
      "Completed exchanges on this essay are kept in this browser. Starting a new conversation clears your local copy.",
    temporary:
      "This conversation disappears from view when you leave this page.",
    notice:
      "Conversations are logged for review. Please avoid sharing sensitive information.",
  },
};

function restoreHistory(key) {
  if (!key) return [];
  try {
    const history = JSON.parse(localStorage.getItem(key))?.history;
    if (!Array.isArray(history)) return [];
    // The old transcript also contained an introductory line and pending replies.
    const turns = [];
    for (let i = 0; i + 1 < history.length; i++) {
      const question = history[i];
      const answer = history[i + 1];
      if (
        question?.from === "user" &&
        answer?.from === "clarus" &&
        !answer.pending &&
        typeof question.text === "string" &&
        typeof answer.text === "string" &&
        answer.text.trim()
      ) {
        turns.push(question, answer);
      }
    }
    return turns;
  } catch {
    return [];
  }
}

function saveHistory(key, history) {
  if (!key) return;
  try {
    if (history.length) localStorage.setItem(key, JSON.stringify({ history }));
    else localStorage.removeItem(key);
  } catch {
    // The chat also works when persistent storage is unavailable.
  }
}

async function streamAnswer(response, onToken) {
  if (!response.ok || !response.body) throw new Error("Missing answer");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const records = buffer.split(/\r?\n\r?\n/);
      buffer = done ? "" : records.pop();
      for (const record of records) {
        const lines = record.split(/\r?\n/);
        const event = lines
          .find((line) => line.startsWith("event:"))
          ?.slice(6)
          .trim();
        if (event === "error") throw new Error("Interrupted answer");
        if (event === "done") {
          if (!answer.trim()) throw new Error("Empty answer");
          return answer;
        }
        if (event !== "token") continue;
        const data = lines
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        const { token } = JSON.parse(data);
        if (typeof token !== "string" || !token) continue;
        answer += token;
        onToken(answer);
      }
      if (done) throw new Error("Incomplete answer");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

const markdownPlugins = [remarkGfm];
function MessageHeading({ children }) {
  return <h3>{children}</h3>;
}
const markdownComponents = {
  h1: MessageHeading,
  h2: MessageHeading,
  h3: MessageHeading,
};

const Message = memo(function Message({ from, text, t }) {
  const user = from === "user";
  return (
    <div className={user ? "dialogue-question" : "dialogue-answer"}>
      <span className="dialogue-author">{user ? t.you : "Clarus"}</span>
      {user ? (
        <p>{text}</p>
      ) : (
        <ReactMarkdown
          remarkPlugins={markdownPlugins}
          components={markdownComponents}
        >
          {text}
        </ReactMarkdown>
      )}
    </div>
  );
});

export default function ChatPanel(props) {
  if (!props.essay?.body && !props.essayCorpus?.length) return null;
  const key = [
    "clarus-chat-history-v4",
    props.contextType || "essay",
    props.language || "nl",
    props.essay?.id || "essay",
  ].join(":");
  // A new language, context or essay gets a fresh transcript and request lifetime.
  return <Conversation key={key} sessionKey={key} {...props} />;
}

function Conversation({
  sessionKey,
  essay,
  essayCorpus = [],
  contextType = "essay",
  initialInput = "",
  initialInputKey = 0,
  variant = "panel",
  language = "nl",
  onClose,
}) {
  const t = copy[language] || copy.nl;
  const isCorpus = contextType === "corpus";
  const embedded = variant === "embedded";
  const storageKey = isCorpus ? null : sessionKey;
  const [history, setHistory] = useState(() => restoreHistory(storageKey));
  const [turn, setTurn] = useState(null);
  const [input, setInput] = useState("");
  const [about, setAbout] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [follow, setFollow] = useState(true);
  const conversationRef = useRef(null);
  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const requestRef = useRef(null);
  const loading = Boolean(turn && !turn.error);
  const empty = !history.length && !turn;
  const length = Array.from(input.trim()).length;
  const tooLong = length > QUESTION_LIMIT;

  useEffect(
    () => () => {
      requestRef.current?.abort();
      requestRef.current = null;
    },
    [],
  );

  useLayoutEffect(() => {
    if (embedded) return;
    const dialog = panelRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    inputRef.current.focus({ preventScroll: true });
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [embedded]);

  useLayoutEffect(() => {
    const container = conversationRef.current;
    if (container && follow) container.scrollTop = container.scrollHeight;
  }, [history, turn, follow, about]);

  useEffect(() => {
    if (!initialInput) return;
    setAbout(false);
    setConfirmReset(false);
    setInput(initialInput);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [initialInput, initialInputKey]);

  function startOver() {
    setHistory([]);
    saveHistory(storageKey, []);
    setTurn(null);
    setInput("");
    setConfirmReset(false);
    setFollow(true);
    inputRef.current.focus({ preventScroll: true });
  }

  async function ask(question) {
    if (!question || requestRef.current) return;
    setConfirmReset(false);
    setFollow(true);
    if (input.trim() === question) setInput("");
    const controller = new AbortController();
    requestRef.current = controller;
    setTurn({ question, answer: "" });
    let answer = "";
    try {
      const endpoint = import.meta.env.VITE_BACKEND_URL;
      if (!endpoint) throw new TypeError("Unavailable");
      const response = await fetch(
        endpoint.replace(/\/$/, "") + "/chat-stream",
        {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            vraag: question,
            language,
            contextType,
            essay: essay?.body || "",
            essayId: essay?.id,
            essayTitle: essay?.title,
            essayCorpus,
            history: history.slice(-HISTORY_LIMIT).map(({ from, text }) => ({
              role: from === "user" ? "user" : "assistant",
              content: text,
            })),
          }),
        },
      );
      const result = await streamAnswer(response, (text) => {
        answer = text;
        setTurn({ question, answer: text });
      });
      if (controller.signal.aborted) throw controller.signal.reason;
      const complete = [
        ...history,
        { from: "user", text: question },
        { from: "clarus", text: result },
      ];
      saveHistory(storageKey, complete);
      setHistory(complete);
      setTurn(null);
    } catch (error) {
      if (requestRef.current !== controller) return;
      const reason = controller.signal.aborted
        ? t.stopped
        : error instanceof TypeError
          ? t.unavailable
          : t.failed;
      setInput((draft) => draft || question);
      setTurn({ question, answer, error: reason });
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  }

  const content = (
    <>
      <header className="dialogue-head">
        <h2>Clarus</h2>
        {isCorpus && <span>{t.indexed(essayCorpus.length)}</span>}
        <div className="dialogue-tools">
          <button
            type="button"
            aria-label={about ? t.back : t.about}
            title={about ? t.back : t.about}
            aria-expanded={about}
            onClick={() => {
              setAbout(!about);
              setConfirmReset(false);
            }}
          >
            {about ? <ArrowUpLeft size={18} /> : <Info size={18} />}
          </button>
          <button
            type="button"
            title={t.newChat}
            aria-label={t.newChat}
            disabled={loading || (empty && !input)}
            aria-expanded={confirmReset}
            onClick={() => {
              setAbout(false);
              setConfirmReset(!confirmReset);
            }}
          >
            <Plus size={20} />
          </button>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              title={t.close}
            >
              <X size={20} />
            </button>
          )}
        </div>
      </header>
      {!isCorpus && <p className="dialogue-subject">{essay.title}</p>}
      {confirmReset && (
        <div className="dialogue-reset">
          <span>{t.reset}</span>
          <button type="button" onClick={() => setConfirmReset(false)}>
            {t.cancel}
          </button>
          <button type="button" onClick={startOver}>
            {t.newChat}
          </button>
        </div>
      )}
      {about && (
        <section className="dialogue-info" tabIndex={0}>
          <h3>{t.about}</h3>
          <p>{t.scope}</p>
          <p>{isCorpus ? t.temporary : t.saved}</p>
          <p>{t.notice}</p>
          <button
            type="button"
            onClick={() => {
              setAbout(false);
              requestAnimationFrame(() =>
                inputRef.current?.focus({ preventScroll: true }),
              );
            }}
          >
            {t.back}
          </button>
        </section>
      )}
      <div className="dialogue-body" hidden={about}>
        <div
          className="dialogue-log"
          role="log"
          tabIndex={0}
          aria-label={t.aria}
          aria-busy={loading}
          ref={conversationRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
          }}
        >
          {empty && (
            <div className="dialogue-welcome">
              <h3>{isCorpus ? t.corpusIntro : t.intro}</h3>
              {isCorpus ? (
                <p>{t.corpusGuide}</p>
              ) : (
                t.starters.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => {
                      setInput(question);
                      inputRef.current.focus();
                    }}
                  >
                    {question}
                    <ArrowUpLeft size={16} aria-hidden="true" />
                  </button>
                ))
              )}
            </div>
          )}
          {history.map((message, index) => (
            <Message key={index} {...message} t={t} />
          ))}
          {turn && (
            <>
              <Message from="user" text={turn.question} t={t} />
              {turn.answer && (
                <Message from="clarus" text={turn.answer} t={t} />
              )}
              {turn.error && (
                <div className="dialogue-interrupted">
                  <span>{turn.error}</span>
                  <button type="button" onClick={() => ask(turn.question)}>
                    {t.retry}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        {!follow && (
          <button
            type="button"
            className="dialogue-latest"
            onClick={() => setFollow(true)}
            aria-label={t.latest}
            title={t.latest}
          >
            <ArrowDown size={18} />
          </button>
        )}
        <p
          role="status"
          className={loading && !turn.answer ? "dialogue-wait" : "sr-only"}
        >
          {loading && !turn.answer ? t.loading : ""}
        </p>
        <form
          className="dialogue-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!tooLong) ask(input.trim());
          }}
        >
          <div className="dialogue-composer">
            <textarea
              value={input}
              rows={1}
              onChange={(event) => setInput(event.target.value)}
              placeholder={isCorpus ? t.corpusPlaceholder : t.placeholder}
              ref={inputRef}
              aria-invalid={tooLong}
              aria-label={isCorpus ? t.corpusPlaceholder : t.placeholder}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  !loading
                ) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }}
            />
            <button
              type={loading ? "button" : "submit"}
              onClick={loading ? () => requestRef.current?.abort() : undefined}
              disabled={!loading && (!length || tooLong)}
              aria-label={loading ? t.stop : t.send}
              title={loading ? t.stop : t.send}
            >
              {loading ? (
                <Square size={15} fill="currentColor" />
              ) : (
                <ArrowUp size={21} />
              )}
            </button>
          </div>
          {length >= QUESTION_LIMIT - 200 && (
            <p className="dialogue-limit" role="status">
              {tooLong && t.tooLong} {length} / {QUESTION_LIMIT}
            </p>
          )}
          <p>{t.notice}</p>
        </form>
      </div>
    </>
  );

  if (embedded) {
    return (
      <section className="dialogue dialogue-embedded" aria-label={t.aria}>
        {content}
      </section>
    );
  }
  return (
    <dialog
      className="dialogue dialogue-drawer"
      ref={panelRef}
      aria-label={t.aria}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientX < event.currentTarget.getBoundingClientRect().left
        )
          onClose();
      }}
    >
      {content}
    </dialog>
  );
}
