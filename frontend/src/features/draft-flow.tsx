import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, FileText, Image, MessageCircleQuestion, Mic, Search, Sparkles, Square, Wand2, X } from "lucide-react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useDraft, useUpdateDraft } from "../api/drafts";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";

type Lens = "question" | "challenge" | "evidence" | "clarify" | "visual";
type MarginNote = { id: string; lens: Lens; quote: string; body: string; status: "open" | "kept" | "dismissed" };
type SpeechResultEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
type BrowserRecognition = {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void; stop: () => void;
};
type RecognitionConstructor = new () => BrowserRecognition;

const lenses: Array<{ id: Lens; label: string; icon: typeof MessageCircleQuestion }> = [
  { id: "question", label: "Question", icon: MessageCircleQuestion }, { id: "challenge", label: "Challenge", icon: Sparkles },
  { id: "evidence", label: "Evidence", icon: Search }, { id: "clarify", label: "Clarify", icon: Wand2 }, { id: "visual", label: "Visual", icon: Image },
];
const replies: Record<Lens, string> = {
  question: "What does this need the reader to already believe? Is that belief earned in the page?",
  challenge: "A thoughtful critic might agree with the feeling here but question the leap in reasoning. What is the strongest alternative explanation?",
  evidence: "This is where a source, example, or lived observation would make the claim more trustworthy.",
  clarify: "The thought is strong. Try naming the subject more precisely, then let the sentence do less at once.",
  visual: "This may be easier to grasp as a small visual. Consider a diagram, comparison, or pull quote rather than an illustration.",
};
const words = (value: string) => value.trim() ? value.trim().split(/\s+/).length : 0;
const notesKey = (id: string) => `humanfirst-margin-${id}`;

export function DraftEditorPage() {
  const { draftId = "" } = useParams();
  const draft = useDraft(draftId);
  const save = useUpdateDraft(draftId);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [ready, setReady] = useState(false);
  const [selection, setSelection] = useState("");
  const [activeLens, setActiveLens] = useState<Lens>("question");
  const [notes, setNotes] = useState<MarginNote[]>([]);
  const [baselineSaved, setBaselineSaved] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);
  const recognition = useRef<BrowserRecognition | null>(null);

  useEffect(() => { if (draft.data && !ready) { setTitle(draft.data.title ?? ""); setBody(draft.data.body ?? ""); setReady(true); } }, [draft.data, ready]);
  useEffect(() => {
    const stored = localStorage.getItem(notesKey(draftId));
    if (stored) try { setNotes(JSON.parse(stored) as MarginNote[]); } catch { localStorage.removeItem(notesKey(draftId)); }
    setBaselineSaved(Boolean(localStorage.getItem(`humanfirst-baseline-${draftId}`)));
  }, [draftId]);

  const wordCount = useMemo(() => words(body), [body]);
  const changed = ready && (title !== (draft.data?.title ?? "") || body !== (draft.data?.body ?? ""));
  const quote = selection || body.trim().split(/\n+/).find(Boolean) || "";
  useEffect(() => {
    if (!changed) return;
    const timer = window.setTimeout(() => save.mutate({ title, body, word_count: wordCount, reading_time_minutes: Math.max(1, Math.ceil(wordCount / 220)) }), 650);
    return () => window.clearTimeout(timer);
  }, [body, changed, save, title, wordCount]);

  if (!draftId) return <Navigate to="/dashboard" replace />;
  if (draft.isLoading || !ready) return <main className="hf-page grid min-h-screen place-items-center text-muted-foreground">Opening your desk…</main>;
  if (draft.isError || !draft.data) return <main className="hf-page grid min-h-screen place-items-center">This page is unavailable.</main>;

  const saveNotes = (next: MarginNote[]) => { setNotes(next); localStorage.setItem(notesKey(draftId), JSON.stringify(next)); };
  function captureSelection(event: React.SyntheticEvent<HTMLTextAreaElement>) { const element = event.currentTarget; setSelection(element.value.slice(element.selectionStart, element.selectionEnd).trim()); }
  function addNote(lens: Lens) {
    if (!quote) return;
    saveNotes([{ id: crypto.randomUUID(), lens, quote, body: replies[lens], status: "open" }, ...notes]);
    setActiveLens(lens);
  }
  function setNoteStatus(id: string, status: MarginNote["status"]) { saveNotes(notes.map((note) => note.id === id ? { ...note, status } : note)); }
  function preserveBaseline() { localStorage.setItem(`humanfirst-baseline-${draftId}`, JSON.stringify({ title, body, createdAt: new Date().toISOString() })); setBaselineSaved(true); }
  function toggleDictation() {
    if (isDictating) { recognition.current?.stop(); return; }
    const browserWindow = window as typeof window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Recognition = browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition;
    if (!Recognition) { setVoiceMessage("Voice dictation is unavailable in this browser. Try a current Chrome, Edge, or Safari."); return; }
    const nextRecognition = new Recognition();
    nextRecognition.continuous = true;
    nextRecognition.interimResults = false;
    nextRecognition.lang = navigator.language || "en-US";
    nextRecognition.onresult = (event) => {
      let transcript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) transcript += result[0].transcript;
      }
      if (transcript) setBody((current) => `${current}${current.trim() ? " " : ""}${transcript.trim()}`);
    };
    nextRecognition.onerror = (event) => { setVoiceMessage(event.error === "not-allowed" ? "Microphone permission was not granted." : "Voice dictation paused. You can try again."); setIsDictating(false); };
    nextRecognition.onend = () => setIsDictating(false);
    recognition.current = nextRecognition;
    setVoiceMessage(null);
    setIsDictating(true);
    navigator.vibrate?.(10);
    nextRecognition.start();
  }

  return <main className="hf-page min-h-screen text-foreground">
    <header className="flex h-14 items-center justify-between border-b border-border bg-[#f8f7f2] px-4 md:px-7">
      <div className="flex items-center gap-4"><Link to="/dashboard" className="grid h-7 w-7 place-items-center border border-foreground font-mono text-xs">H</Link><span className="hidden font-mono text-xs text-muted-foreground sm:block">DESK / {title || "UNTITLED"}</span></div>
      <div className="flex items-center gap-4 font-mono text-xs text-muted-foreground"><button type="button" onClick={toggleDictation} className={`flex items-center gap-2 border px-2.5 py-1.5 transition ${isDictating ? "border-[#b14435] bg-[#f7ded7] text-[#8f3026]" : "border-border hover:bg-white"}`}><span className={isDictating ? "animate-pulse" : ""}>{isDictating ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-3.5 w-3.5" />}</span>{isDictating ? "STOP" : "DICTATE"}</button><span className="hidden sm:inline">{save.isPending || changed ? "SAVING" : "SAVED"}</span><span>{wordCount} WORDS</span></div>
    </header>
    <div className="grid min-h-[calc(100vh-3.5rem)] lg:grid-cols-[12rem_minmax(0,1fr)_20rem]">
      <aside className="hidden border-r border-border bg-[#f2f0e9] p-5 lg:flex lg:flex-col">
        <p className="font-mono text-xs text-muted-foreground">THIS PAGE</p>
        <nav className="mt-5 grid gap-1 text-sm"><button className="flex items-center gap-3 bg-[#e3eaff] px-3 py-2 text-left font-medium"><FileText className="h-4 w-4" />Draft</button><button className="flex items-center gap-3 px-3 py-2 text-left text-muted-foreground"><MessageCircleQuestion className="h-4 w-4" />Margin <span className="ml-auto font-mono text-xs">{notes.filter((n) => n.status === "open").length}</span></button><button className="flex items-center gap-3 px-3 py-2 text-left text-muted-foreground"><Image className="h-4 w-4" />Assets</button></nav>
        <p className="mt-auto border-t border-border pt-4 font-mono text-[0.68rem] leading-5 text-muted-foreground">AI is a reader here. It cannot write into your page without permission.</p>
      </aside>
      <section className="min-w-0 px-4 py-7 md:px-10 lg:px-14">
        <div className="mx-auto max-w-3xl border border-border bg-[#fffefa]">
          <div className="flex items-center justify-between border-b border-border px-6 py-3 font-mono text-xs text-muted-foreground"><span>FIRST DRAFT</span><span>{baselineSaved ? "ORIGINAL THOUGHT SAVED" : "PRIVATE WORKING PAGE"}</span></div>
          <div className="px-6 py-9 md:px-14 md:py-12">
            <Input value={title} onChange={(event) => setTitle(event.target.value)} className="h-auto border-0 bg-transparent px-0 py-0 font-serif text-3xl font-medium tracking-tight shadow-none focus-visible:ring-0 md:text-4xl" placeholder="Untitled" aria-label="Draft title" />
            <Textarea value={body} onChange={(event) => setBody(event.target.value)} onSelect={captureSelection} onMouseUp={captureSelection} className="mt-9 min-h-[31rem] resize-none border-0 bg-transparent px-0 font-mono text-[1rem] leading-8 shadow-none focus-visible:ring-0" placeholder="Begin with what you believe, notice, or need to decide…" aria-label="Draft body" />
            <div className="mt-4 flex items-center justify-between border-t border-border pt-3 font-mono text-xs text-muted-foreground"><span>{selection ? "TEXT SELECTED" : "SELECT A PASSAGE TO ASK A READER"}</span><span>{Math.max(1, Math.ceil(wordCount / 220))} MIN READ</span></div>
          </div>
        </div>
        <div className="mx-auto mt-4 flex max-w-3xl flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-xs text-muted-foreground">{baselineSaved ? "Your first version is preserved." : "Nothing is shared until you choose."}</p>{voiceMessage ? <p className="mt-2 text-xs text-[#8f3026]">{voiceMessage}</p> : null}</div><Button disabled={!body.trim() || baselineSaved} onClick={preserveBaseline}>{baselineSaved ? <><Check className="mr-2 h-4 w-4" />Baseline saved</> : <><BookOpen className="mr-2 h-4 w-4" />Save original thought</>}</Button></div>
      </section>
      <aside className="border-l border-border bg-[#f8f7f2] p-4 md:p-5">
        <p className="font-mono text-xs text-muted-foreground">CORRESPONDENCE</p><p className="mt-2 font-serif text-2xl leading-tight">Invite a sharper read.</p><p className="mt-2 text-sm leading-6 text-muted-foreground">Select a passage, then choose the kind of help you need.</p>
        <div className="mt-5 grid gap-2">{lenses.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => addNote(id)} className={`flex items-center gap-3 border px-3 py-2.5 text-left text-sm transition ${activeLens === id ? "border-foreground bg-[#e3eaff]" : "border-border bg-transparent hover:bg-white"}`}><Icon className="h-4 w-4" />{label}</button>)}</div>
        <div className="mt-7 space-y-3">{notes.filter((note) => note.status !== "dismissed").slice(0, 3).map((note) => <article key={note.id} className="border border-border bg-white p-3"><div className="flex items-center justify-between"><span className="font-mono text-[0.65rem] uppercase text-primary">{note.lens}</span><button onClick={() => setNoteStatus(note.id, "dismissed")} aria-label="Dismiss note"><X className="h-3.5 w-3.5" /></button></div><p className="mt-2 border-l-2 border-[#f2c6b7] pl-2 font-serif text-sm leading-5">“{note.quote}”</p><p className="mt-3 text-sm leading-5">{note.body}</p><div className="mt-3 flex gap-2"><button className="font-mono text-xs text-primary hover:underline" onClick={() => setNoteStatus(note.id, "kept")}>{note.status === "kept" ? "Kept" : "Keep note"}</button><button className="font-mono text-xs text-muted-foreground hover:underline" onClick={() => setSelection(note.quote)}>Focus text</button></div></article>)}</div>
      </aside>
    </div>
  </main>;
}
