"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getPackage } from "@/data/packages";
import { useCart } from "@/lib/cart";
import { LENGTH_MAX, LENGTH_MIN, parseLength, QUESTIONS, recommend, type Answers, type PackageId } from "@/lib/consult";
import { formatPrice, site } from "@/lib/site";

/** Guided consultation: five questions, then a recommended package priced for the yacht. */
export function Consultant() {
  const router = useRouter();
  const { add } = useCart();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [lengthText, setLengthText] = useState("");
  const [error, setError] = useState("");
  const [booking, setBooking] = useState(false);

  const done = step >= QUESTIONS.length;
  const q = QUESTIONS[step];
  const length = parseLength(answers.length ?? "");

  function answer(id: string, value: string) {
    setAnswers((a) => ({ ...a, [id]: value }));
    setError("");
    setStep((s) => s + 1);
  }

  function submitLength(e: React.FormEvent) {
    e.preventDefault();
    if (!parseLength(lengthText)) {
      setError(`Enter a length between ${LENGTH_MIN} and ${LENGTH_MAX} ft.`);
      return;
    }
    answer("length", String(parseLength(lengthText)));
  }

  function book(id: PackageId) {
    const p = getPackage(id);
    if (!p || !length || booking) return;
    setBooking(true);
    add({
      id: p.id,
      name: `${p.name} package (annual)`,
      price: p.pricePerFoot,
      unit: "per-foot",
      minQty: LENGTH_MIN,
      maxQty: LENGTH_MAX,
      href: "/services",
      quantity: length,
    });
    router.push("/checkout");
  }

  function restart() {
    setStep(0);
    setAnswers({});
    setLengthText("");
    setError("");
  }

  return (
    <div id="consult" data-nw-consultant className="scroll-mt-40 border border-navy-100 bg-white p-6 shadow-2xl sm:p-10">
      {!done && q ? (
        <div>
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.25em] text-navy-500">
            <span>{site.contactName}&apos;s questions · {step + 1} of {QUESTIONS.length}</span>
            {step > 0 && (
              <button type="button" onClick={() => setStep((s) => s - 1)} className="uppercase tracking-[0.25em] text-navy-500 hover:text-navy-900">
                Back
              </button>
            )}
          </div>
          <div className="mt-3 h-0.5 bg-navy-100">
            <div className="h-0.5 bg-sea-500 transition-all" style={{ width: `${(step / QUESTIONS.length) * 100}%` }} />
          </div>
          <PreviousNote answers={answers} step={step} />
          <h3 className="mt-6 font-display text-3xl text-navy-900 sm:text-4xl">{q.prompt}</h3>
          {q.kind === "length" ? (
            <form onSubmit={submitLength} className="mt-6" noValidate>
              <p className="text-sm text-navy-600">{q.help}</p>
              <div className="mt-4 flex flex-wrap items-end gap-4">
                <label className="text-xs font-semibold uppercase tracking-[0.2em] text-navy-500">
                  Length (ft)
                  <input
                    autoFocus
                    type="number"
                    inputMode="numeric"
                    min={LENGTH_MIN}
                    max={LENGTH_MAX}
                    value={lengthText}
                    onChange={(e) => {
                      setLengthText(e.target.value);
                      setError("");
                    }}
                    aria-invalid={error ? true : undefined}
                    className="mt-1 block w-32 border-0 border-b border-navy-300 bg-transparent px-0 py-2 font-display text-3xl text-navy-900 focus:border-sea-500 focus:outline-none focus:ring-0"
                  />
                </label>
                <button type="submit" className="bg-navy-950 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-sea-200 hover:bg-navy-800">
                  Continue
                </button>
              </div>
              {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
            </form>
          ) : (
            <div className="mt-6 grid gap-3">
              {q.choices.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => answer(q.id, c.id)}
                  className={`border px-5 py-4 text-left text-navy-900 transition hover:border-navy-900 hover:bg-navy-50 ${answers[q.id] === c.id ? "border-navy-900" : "border-navy-200"}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <Result answers={answers} length={length} onBook={book} onRestart={restart} booking={booking} />
      )}
    </div>
  );
}

function Result({
  answers,
  length,
  onBook,
  onRestart,
  booking,
}: {
  answers: Answers;
  length: number | null;
  onBook: (id: PackageId) => void;
  onRestart: () => void;
  booking: boolean;
}) {
  const rec = recommend(answers);
  const pkg = getPackage(rec.id)!;
  if (!length) return null;
  return (
    <div>
      <PreviousNote answers={answers} step={QUESTIONS.length} />
      <p className="mt-6 text-xs font-semibold uppercase tracking-[0.25em] text-sea-600">My recommendation</p>
      <h3 className="mt-3 font-display text-4xl text-navy-900 sm:text-5xl">{pkg.name} package</h3>
      <p className="mt-4 font-display text-4xl text-navy-900">
        {formatPrice(pkg.pricePerFoot * length)}
        <span className="text-base text-navy-500"> a year for your {length} ft yacht, VAT included</span>
      </p>
      <h4 className="mt-8 text-xs font-semibold uppercase tracking-[0.25em] text-navy-500">Why I&apos;d choose it for you</h4>
      <ul className="mt-3 space-y-2 text-navy-700">
        {rec.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <h4 className="mt-8 text-xs font-semibold uppercase tracking-[0.25em] text-navy-500">Included</h4>
      <ul className="mt-3 space-y-1 text-sm text-navy-700">
        {pkg.includes.map((i) => (
          <li key={i}>· {i}</li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={booking}
          onClick={() => onBook(pkg.id as PackageId)}
          className="bg-sea-400 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-navy-950 hover:bg-sea-300 disabled:opacity-60"
        >
          {booking ? "Opening checkout…" : `Book ${pkg.name}`}
        </button>
        <button type="button" onClick={onRestart} className="text-sm text-navy-500 underline underline-offset-4 hover:text-navy-900">
          Change my answers
        </button>
      </div>
      <div className="mt-8 border-t border-navy-100 pt-6">
        <p className="text-navy-700">
          I review every booking personally and will confirm your first visit within one working day.
        </p>
        <p className="mt-3 font-display text-2xl italic text-navy-900">{site.contactName}</p>
        <p className="mt-4 text-xs text-navy-500">Prices per year, VAT included. Parts are charged separately.</p>
      </div>
    </div>
  );
}

/** Brían's short note on the answer just given. */
function PreviousNote({ answers, step }: { answers: Answers; step: number }) {
  const prev = QUESTIONS[step - 1];
  if (!prev || prev.kind !== "choice") return null;
  const note = prev.choices.find((c) => c.id === answers[prev.id])?.note;
  if (!note) return null;
  return <p className="mt-6 border-l-2 border-sea-400 pl-4 font-display text-xl italic text-navy-700">{note}</p>;
}
