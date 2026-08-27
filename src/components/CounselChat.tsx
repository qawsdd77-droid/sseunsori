import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowUp, Eraser, Image as ImageIcon, X } from "@phosphor-icons/react";
import { streamCounsel, type ChatImage, type ChatTurn, type Heat } from "../lib/counsel";
import { filesToImages, imageSrc } from "../lib/image";

const STORE_KEY = "ssori-session";

type Session = {
  heat: Heat;
  messages: ChatTurn[];
};

function loadSession(): Session {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return { heat: "direct", messages: [] };
    const parsed = JSON.parse(raw) as Session;
    if (parsed.heat !== "hot" && parsed.heat !== "direct") parsed.heat = "direct";
    if (!Array.isArray(parsed.messages)) parsed.messages = [];
    return parsed;
  } catch {
    return { heat: "direct", messages: [] };
  }
}

function persist(heat: Heat, messages: ChatTurn[]) {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ heat, messages }));
  } catch {
    const slim = messages.map((m) => ({ role: m.role, content: m.content }));
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ heat, messages: slim }));
    } catch {
      /* quota */
    }
  }
}

export function CounselChat() {
  const [heat, setHeat] = useState<Heat>(() => loadSession().heat);
  const [messages, setMessages] = useState<ChatTurn[]>(() => loadSession().messages);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<ChatImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    persist(heat, messages);
  }, [heat, messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (!files.length) return;
    try {
      const extra = await filesToImages(files);
      setPending((cur) => {
        const next = [...cur, ...extra].slice(0, 4);
        return next;
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "이미지를 붙이지 못했어.");
    }
  }

  async function send() {
    const text = draft.trim();
    if ((!text && pending.length === 0) || busy) return;

    const userTurn: ChatTurn = {
      role: "user",
      content: text,
      images: pending.length ? pending : undefined,
    };
    const next: ChatTurn[] = [...messages, userTurn];
    setDraft("");
    setPending([]);
    setError(null);
    setBusy(true);
    setMessages([...next, { role: "assistant", content: "" }]);

    try {
      await streamCounsel(next, heat, (delta) => {
        setMessages((cur) => {
          const copy = [...cur];
          const last = copy[copy.length - 1];
          if (!last || last.role !== "assistant") return copy;
          copy[copy.length - 1] = { role: "assistant", content: last.content + delta };
          return copy;
        });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "지금은 답을 못 만들었어.";
      setError(message);
      setMessages((cur) => {
        const last = cur[cur.length - 1];
        if (last?.role === "assistant" && last.content === "") return cur.slice(0, -1);
        return cur;
      });
    } finally {
      setBusy(false);
      areaRef.current?.focus();
    }
  }

  function reset() {
    if (busy) return;
    setMessages([]);
    setPending([]);
    setError(null);
    sessionStorage.removeItem(STORE_KEY);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
  }

  return (
    <div className="desk">
      <header className="mast">
        <p className="kicker">개인 상담</p>
        <h1>쓴소리</h1>
        <p className="lede">좋은 말만 하지 않는다. 회피를 짚고, 오늘 할 일을 남긴다.</p>
        <div className="heat" role="radiogroup" aria-label="말투">
          <button
            type="button"
            role="radio"
            aria-checked={heat === "direct"}
            className={heat === "direct" ? "on" : ""}
            onClick={() => setHeat("direct")}
            disabled={busy}
          >
            직설
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={heat === "hot"}
            className={heat === "hot" ? "on" : ""}
            onClick={() => setHeat("hot")}
            disabled={busy}
          >
            더 세게
          </button>
        </div>
      </header>

      <main className="thread" aria-live="polite">
        {messages.length === 0 ? (
          <p className="empty">지금 걸리는 일을 적거나, 캡처·사진을 붙여. 배경 설명은 나중에.</p>
        ) : (
          messages.map((m, i) => (
            <article key={`${m.role}-${i}`} className={m.role}>
              <p className="who">{m.role === "user" ? "나" : "쓴소리"}</p>
              {m.images?.length ? (
                <ul className="thumbs">
                  {m.images.map((img, j) => (
                    <li key={j}>
                      <img src={imageSrc(img)} alt={`첨부 ${j + 1}`} />
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="body">
                {m.content || (busy && i === messages.length - 1 ? "…" : "")}
              </div>
            </article>
          ))
        )}
        <div ref={endRef} />
      </main>

      {error ? <p className="err">{error}</p> : null}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }}
      >
        {pending.length ? (
          <ul className="pending">
            {pending.map((img, i) => (
              <li key={i}>
                <img src={imageSrc(img)} alt="" />
                <button
                  type="button"
                  className="kill"
                  aria-label="이미지 빼기"
                  onClick={() => setPending((cur) => cur.filter((_, j) => j !== i))}
                >
                  <X size={12} weight="bold" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <textarea
          ref={areaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder="고민을 적거나 이미지를 붙여넣기. Enter로 보내기."
          rows={3}
          disabled={busy}
          maxLength={4000}
        />
        <div className="bar">
          <div className="left">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="ghost"
              onClick={() => fileRef.current?.click()}
              disabled={busy || pending.length >= 4}
            >
              <ImageIcon size={18} />
              이미지
            </button>
            <button type="button" className="ghost" onClick={reset} disabled={busy || (messages.length === 0 && pending.length === 0)}>
              <Eraser size={18} />
              비우기
            </button>
          </div>
          <button type="submit" className="send" disabled={busy || (!draft.trim() && pending.length === 0)}>
            <ArrowUp size={18} weight="bold" />
            {busy ? "듣는 중" : "보내기"}
          </button>
        </div>
      </form>
    </div>
  );
}
