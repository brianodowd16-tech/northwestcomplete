"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ackFor, describeAnswers, labelFor, suggestProducts, nextStep, recommend, stepsFor, type Answers, type Recommendation, type StepId } from "@/lib/consultation";
import { formatPrice } from "@/lib/money";
import type { SuggestProduct } from "@/lib/suggest";
import { BookingFlow } from "./BookingFlow";
import { useCart } from "./cart";
import { Icon } from "./Icon";

type Item =
  | { kind: "bot"; text: string }
  | { kind: "me"; text: string }
  | { kind: "reco"; reco: Recommendation; picks: SuggestProduct[]; exact: boolean }
  | { kind: "typing" };

type Qa = { role: "user" | "assistant"; content: string };

const GREETING = "Welcome to O'Dowd's. Tell us a little about your home and we'll point you to the right fire: the right fuel, the right size, and one that suits how you live. It takes about a minute.";

/** A natural pause before each reply, skipped for people who prefer reduced motion. */
const pause = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 650;

type Props = { aiEnabled: boolean; email: string; bookingEnabled?: boolean; products?: SuggestProduct[] };

export function Consultation({ aiEnabled, email, bookingEnabled = false, products = [] }: Props) {
  const [answers, setAnswers] = useState<Answers>({});
  const [items, setItems] = useState<Item[]>([{ kind: "bot", text: GREETING }]);
  const [qa, setQa] = useState<Qa[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<null | "form" | "sent" | `book:${string}`>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const step = nextStep(answers);
  const steps = stepsFor(answers);
  const done = !step;
  const reco = done ? recommend(answers) : null;
  const answered = steps.filter((s) => answers[s.id]).length;
  const summary = () => [describeAnswers(answers), reco ? `Recommendation: ${reco.title}` : ""].filter(Boolean).join(" · ");

  useEffect(() => {
    const el = bodyRef.current;
    if (el && items.length > 1) el.scrollTop = el.scrollHeight;
  }, [items, mode, step]);

  function choose(id: StepId, optionId: string) {
    if (thinking) return;
    const next = { ...answers, [id]: optionId };
    setItems((prev) => [...prev, { kind: "me", text: labelFor(id, optionId) }]);
    setThinking(true);
    window.setTimeout(() => {
      setAnswers(next);
      setThinking(false);
      reply(id, optionId, next);
    }, pause());
  }

  function reply(id: StepId, optionId: string, next: Answers) {
    const add: Item[] = [];
    const ack = ackFor(id, optionId);
    if (ack && nextStep(next)) add.push({ kind: "bot", text: ack });
    if (!nextStep(next)) {
      const r = recommend(next);
      const { items: picks, exact } = suggestProducts(next, products);
      add.push(
        {
          kind: "bot",
          text: !picks.length
            ? "Thank you. Here's what we'd recommend. The right model isn't among the pieces available online today, so let us send you a personal quote."
            : exact
              ? "Thank you, that's everything we need. Here's what we'd recommend, and the pieces ready for you now:"
              : "Thank you. Here's what we'd recommend. That exact type isn't available online today, but these pieces would suit your home beautifully:",
        },
        { kind: "reco", reco: r, picks, exact },
        { kind: "bot", text: aiEnabled ? "Any questions about these, or anything else? Ask us below. We're also happy to send you a personal quote." : "If you'd like, we can send you a personal quote." },
      );
    }
    setItems((prev) => [...prev, ...add]);
  }

  function restart() {
    setAnswers({});
    setQa([]);
    setMode(null);
    setFormError(null);
    setThinking(false);
    setItems([{ kind: "bot", text: "Of course. Let's start again." }]);
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setQuestion("");
    const history: Qa[] = [...qa, { role: "user" as const, content: text }].slice(-12);
    setItems((prev) => [...prev, { kind: "me", text }, { kind: "typing" }]);
    setBusy(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, context: summary() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      const reply: string = res.ok ? data.reply : data.error || "Something went wrong. Please try again.";
      setItems((prev) => [...prev.filter((i) => i.kind !== "typing"), { kind: "bot", text: reply }]);
      if (res.ok) setQa([...history, { role: "assistant" as const, content: reply }]);
    } catch {
      setItems((prev) => [...prev.filter((i) => i.kind !== "typing"), { kind: "bot", text: "I couldn't reach the server. Please check your connection and try again." }]);
    } finally {
      setBusy(false);
    }
  }

  async function submitLead(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const f = new FormData(e.currentTarget);
    const payload = {
      name: String(f.get("name") ?? ""),
      email: String(f.get("email") ?? ""),
      town: String(f.get("town") ?? ""),
      message: String(f.get("message") ?? ""),
      company: String(f.get("company") ?? ""),
      consultation: summary(),
      priority: reco?.priority ?? "normal",
      source: "sales-consultant",
    };
    setBusy(true);
    try {
      const res = await fetch("/api/enquiry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "We couldn't send your request.");
      setMode("sent");
      setItems((prev) => [...prev, { kind: "bot", text: `Thank you, ${payload.name.split(" ")[0]}. One of our specialists will be in touch by email within one working day.` }]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const progress = done ? 100 : Math.round((answered / steps.length) * 100);

  return (
    <div className="consult__panel" aria-label="Online fire consultant">
      <div className="consult__bar">
        <div className="consult__avatar"><Icon name="flame" size={20} /></div>
        <div>
          <strong>O&apos;Dowd&apos;s fire specialists</strong>
          <span>Here to help</span>
        </div>
        <div className="consult__progress">{done ? "Recommendation" : `${answered + 1} of ${steps.length}`}</div>
      </div>
      <div className="consult__meter" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>

      <div className="consult__body" ref={bodyRef} aria-live="polite">
        {items.map((item, i) =>
          item.kind === "typing" ? (
            <div key={i} className="msg msg--bot msg--typing" aria-label="Typing"><i /><i /><i /></div>
          ) : item.kind === "reco" ? (
            <div key={i} className="reco-wrap">
              <RecoCard reco={item.reco} />
              {item.picks.length > 0 && <Picks picks={item.picks} label={item.exact ? "Ready for you now" : "Would also suit your home"} />}
            </div>
          ) : (
            <div key={i} className={`msg msg--${item.kind}`}>
              {item.text.split("\n").filter(Boolean).map((p, j) => <p key={j}>{p}</p>)}
            </div>
          ),
        )}

        {thinking && <div className="msg msg--bot msg--typing" aria-label="Typing"><i /><i /><i /></div>}

        {step && !thinking && (
          <>
            <div className="msg msg--bot" key={`q-${step.id}`}>
              <p><strong>{step.question}</strong></p>
              {step.help && <p className="muted" style={{ fontSize: ".85rem" }}>{step.help}</p>}
            </div>
            <div className="choices" role="group" aria-label={step.question}>
              {step.options.map((o) => (
                <button key={o.id} type="button" className="choice-btn" onClick={() => choose(step.id, o.id)}>
                  <strong>{o.label}</strong>
                  {o.hint && <small>{o.hint}</small>}
                </button>
              ))}
            </div>
            {answered > 0 && <button type="button" className="text-btn" style={{ alignSelf: "flex-start" }} onClick={restart}>Start again</button>}
          </>
        )}

        {done && mode === null && (
          <div className="consult__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => setMode("form")}>Request a personal quote <Icon name="arrow" size={16} /></button>
            <Link className="btn btn--outline btn--sm" href="/shop">View everything available</Link>
            {bookingEnabled && <button type="button" className="btn btn--outline btn--sm" onClick={() => setMode(answers.project === "service" ? "book:service" : "book:showroom")}>Book a visit</button>}
            <button type="button" className="text-btn" onClick={restart}>Start again</button>
          </div>
        )}

        {mode?.startsWith("book:") && (
          <div className="consult__booking">
            <BookingFlow key={mode} compact initialType={mode.slice(5)} context={{ consultation: summary(), project: answers.project, priority: reco?.priority ?? "normal", source: "consultation" }} />
            <button type="button" className="text-btn" onClick={() => setMode(null)}>Back to our recommendation</button>
          </div>
        )}

        {mode === "form" && (
          <form className="lead-form" onSubmit={submitLead}>
            <strong>Your personal quote</strong>
            <p className="muted" style={{ margin: 0, fontSize: ".86rem" }}>One of our specialists will email you within one working day. Your answers above come with it, so there&apos;s nothing to repeat.</p>
            {formError && (
              <p className="alert alert--error" role="alert" style={{ margin: 0 }}>
                {formError} You can also email <a className="link" href={`mailto:${email}`}>{email}</a>.
              </p>
            )}
            <div className="row-2">
              <label htmlFor="lead-name">Name<input id="lead-name" name="name" autoComplete="name" required minLength={2} maxLength={80} /></label>
              <label htmlFor="lead-email">Email<input id="lead-email" name="email" type="email" autoComplete="email" required maxLength={120} /></label>
            </div>
            <label htmlFor="lead-town">Town or Eircode<input id="lead-town" name="town" autoComplete="address-level2" maxLength={80} /></label>
            <label htmlFor="lead-message">Anything else? (optional)<textarea id="lead-message" name="message" maxLength={2000} placeholder="Anything we should know: the room, a model you liked…" /></label>
            <div className="hp" aria-hidden="true"><label htmlFor="lead-company">Company</label><input id="lead-company" name="company" tabIndex={-1} autoComplete="off" /></div>
            <div className="consult__actions">
              <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
              <button type="button" className="btn btn--outline btn--sm" onClick={() => setMode(null)}>Back</button>
            </div>
          </form>
        )}
      </div>

      {aiEnabled && (
        <form className="consult__foot" onSubmit={ask}>
          <label htmlFor="consult-question" className="sr-only">Ask the consultant</label>
          <input id="consult-question" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask us anything: sizing, flues, a particular model…" maxLength={1500} autoComplete="off" />
          <button type="submit" className="btn btn--dark btn--sm" disabled={busy || !question.trim()} aria-label="Send question"><Icon name="send" size={16} /></button>
          <p className="consult__note">Instant answers are written by our assistant from our specialists&apos; guidance.</p>
        </form>
      )}
    </div>
  );
}

function RecoCard({ reco }: { reco: Recommendation }) {
  return (
    <div className="reco">
      <div className="reco__head">
        <small>Our recommendation</small>
        <h4>{reco.title}</h4>
        <p>{reco.summary}</p>
      </div>
      {reco.points.length > 0 && (
        <ul>
          {reco.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <div className="reco__links">
        {reco.links.map((l) => <Link key={l.href} href={l.href}>{l.label} →</Link>)}
      </div>
    </div>
  );
}

function Picks({ picks, label }: { picks: SuggestProduct[]; label: string }) {
  const { add } = useCart();
  const router = useRouter();
  const [added, setAdded] = useState<number | null>(null);
  return (
    <div className="picks">
      <span className="picks__label">{label}</span>
      {picks.map((p) => {
        const line = { id: p.id, slug: p.slug, name: p.name, image: p.image, priceCents: p.priceCents, maxQty: p.maxQty };
        return (
          <div key={p.id} className="pick">
            <Link href={`/shop/${p.slug}`} className="pick__img">{p.image && <Image src={p.image} alt={p.name} fill sizes="88px" />}</Link>
            <div className="pick__body">
              <Link href={`/shop/${p.slug}`} className="pick__name">{p.name}</Link>
              <span className="price">
                <span className="price__now">{formatPrice(p.priceCents)}</span>
              </span>
              <span className="pick__actions">
                <button type="button" className="btn btn--primary btn--sm" onClick={() => { add(line, 1); router.push("/checkout"); }}>Buy now</button>
                <button type="button" className="text-btn" onClick={() => { add(line, 1); setAdded(p.id); }}>{added === p.id ? "Added ✓" : "Add to basket"}</button>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
