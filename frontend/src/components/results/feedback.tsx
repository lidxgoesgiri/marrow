"use client";

import { clozeHintId } from "@/lib/feedback-id";
import { useT } from "@/lib/i18n";
import { practiceId } from "@/lib/practice-id";

/** An engine sentence in the interface language; the part quoted from the lesson stays as written. */
export function Feedback({
  text,
  className,
  question = null,
  hint,
  bundled,
}: {
  text: string;
  className?: string;
  question?: string | null;
  hint?: string;
  bundled: boolean;
}) {
  const { t, lang } = useT();
  const [lead, lesson] = t.studio.results.feedback(text);
  // On the Indonesian page, mark what is still English: engine wording with no translation yet
  // (it comes back whole, with no lead), and text quoted from a sample lesson. A learner's own
  // notes keep the page language.
  const english = (fromLesson: boolean) => (lang === "id" && (!fromLesson || bundled) ? "en" : undefined);
  // While an idea is still open, the lesson's own answer waits behind a hint the learner asks for.
  // When the lesson part is the question itself, the card already shows it; the hint is then
  // the lesson's own, so every open idea has one to ask for.
  if (question) {
    const sentence = !lead ? text : lesson ? lead.replace(/\s*[^.!?]*:$/, "") : lead;
    const translated = lang === "id" ? practiceId.get(question) : undefined;
    const raw = translated?.hint ?? (lead && lesson && lesson !== question ? lesson : hint);
    // A fill-in hint from the learner's own notes is engine wording, so it follows the page.
    const cloze = lang === "id" && raw ? clozeHintId(raw) : null;
    const reveal = cloze ?? raw;
    return (
      <div className="grid gap-1">
        {sentence && (
          <p className={className} lang={lead ? undefined : english(false)}>
            {sentence}
          </p>
        )}
        {reveal && (
          <details className="w-fit">
            <summary className="min-h-11 cursor-pointer content-center font-bold text-primary underline-offset-4 hover:underline">
              {t.studio.results.showHint}
            </summary>
            <p className="mt-1" lang={translated || cloze ? undefined : english(true)}>
              {reveal}
            </p>
          </details>
        )}
      </div>
    );
  }
  return (
    <p className={className}>
      {lead}
      {lead && lesson ? " " : ""}
      {lesson && <span lang={english(Boolean(lead))}>{lesson}</span>}
    </p>
  );
}
