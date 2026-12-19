"use client";

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, PencilLine } from "lucide-react";
import { PillSwitch } from "@/components/motion-primitives";
import { AnnotatedText } from "@/components/results/annotated-text";
import { RescueList } from "@/components/results/rescue-list";
import { ScoreDuel } from "@/components/results/score-duel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { auditRecall, findPack, personas } from "@/lib/engine";
import { useT } from "@/lib/i18n";

const SAMPLES = personas().map((persona) => ({ persona, pack: findPack(persona.study_pack_id)! }));
const OPTIONS = SAMPLES.map(({ persona }) => ({ value: persona.id, label: persona.name }));

/** A synthetic learner's recall, graded twice on this device as you edit it. */
export function FairnessWidget() {
  const { t } = useT();
  const [personaId, setPersonaId] = useState(SAMPLES[0].persona.id);
  const { persona, pack } = SAMPLES.find((s) => s.persona.id === personaId) ?? SAMPLES[0];
  // One draft per learner, so switching away and back keeps what you typed.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const text = drafts[persona.id] ?? persona.recall_text;
  const setText = (next: string) => setDrafts((d) => ({ ...d, [persona.id]: next }));
  const [editing, setEditing] = useState(false);
  const [announced, setAnnounced] = useState("");
  // Deferring only helps while typing; when the learner changes, grade their own text at once.
  const lagging = useDeferredValue(text);
  const deferred = editing ? lagging : text;
  const editButton = useRef<HTMLButtonElement>(null);
  const report = useMemo(
    () => auditRecall(pack, deferred, persona.channel, persona.jol_confidence),
    [pack, deferred, persona],
  );
  const id = useId();
  const rigid = report.rigid_baseline.score;
  const meaning = report.meaning_score;
  // A pasted lesson or a bare list of terms is not graded as usual; the note says why.
  const advice = report.anti_gaming_flags.map((flag) => t.labels.flagAdvice[flag]);
  const localizedSubject = (t.subjects[pack.subject] ?? pack.subject).toLowerCase();
  const meta = t.personas[persona.id];
  const [changed, setChanged] = useState(false);

  // Announce the new scores once typing pauses or the learner changes, not on every keystroke.
  const announcement = [t.fairness.announced(rigid, meaning), ...advice].join(" ");
  useEffect(() => {
    if (!changed) return;
    const timer = setTimeout(() => setAnnounced(announcement), 900);
    return () => clearTimeout(timer);
  }, [changed, announcement]);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"
    >
      <div
        role="group"
        aria-label={t.fairness.switcherLabel}
        className="mb-4 inline-flex rounded-full border border-input bg-secondary/80 p-0.5 dark:border-border-strong"
      >
        <PillSwitch
          options={OPTIONS}
          value={persona.id}
          onChange={(next) => {
            setPersonaId(next);
            setEditing(false);
            setChanged(true);
          }}
        />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id={`${id}-title`} className="text-xl font-bold">
            {t.fairness.title(persona.name, localizedSubject)}
          </h2>
          <p className="text-muted-foreground">
            {meta?.profile ?? persona.profile} · {t.labels.channel[persona.channel]}
          </p>
        </div>
        <Badge variant="outline" className="border-border-strong">
          {t.home.syntheticBadge}
        </Badge>
      </div>

      <div className="mt-4 border-t pt-4">
        {editing ? (
          <div className="grid gap-2">
            <label htmlFor={`${id}-text`} className="font-bold">
              {t.fairness.editLabel(persona.name)}
            </label>
            <Textarea
              id={`${id}-text`}
              value={text}
              maxLength={3000}
              spellCheck={false}
              rows={5}
              onChange={(e) => {
                setText(e.target.value);
                setChanged(true);
              }}
              className="ruled text-lg"
            />
          </div>
        ) : (
          <AnnotatedText
            key={persona.id}
            text={deferred}
            rescued={report.rescued_tokens.map((tok) => tok.learner_token)}
            className="rounded-lg border bg-background px-4 py-3 text-lg leading-[1.85]"
          />
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button ref={editButton} type="button" variant="outline" onClick={() => setEditing((v) => !v)}>
            {editing ? <Check aria-hidden /> : <PencilLine aria-hidden />}
            {editing ? t.fairness.doneEditing : t.fairness.editBtn}
          </Button>
          {text !== persona.recall_text && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setText(persona.recall_text);
                // This button disappears once the text is restored; keep keyboard focus nearby.
                editButton.current?.focus();
              }}
            >
              {t.fairness.restore(persona.name)}
            </Button>
          )}
        </div>
      </div>

      <ScoreDuel
        className="mt-5"
        rigid={rigid}
        meaning={meaning}
        penalized={report.rigid_baseline.penalized_tokens.length}
        flagged={advice.length > 0}
      />
      {advice.length > 0 && (
        <div className="mt-3 flex items-start gap-3 rounded-xl border border-blindspot/30 bg-blindspot-surface p-4">
          <AlertTriangle aria-hidden className="mt-1 size-5 shrink-0 text-blindspot" />
          <div className="grid gap-1">
            {advice.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>
      )}
      <p role="status" className="sr-only">
        {announced}
      </p>

      {report.rescued_tokens.length > 0 && (
        <details className="group mt-4">
          <summary className="flex min-h-11 cursor-pointer items-center rounded-md font-bold text-link underline underline-offset-4">
            <span className="group-open:hidden">{t.fairness.seeRescued(report.rescued_tokens.length)}</span>
            <span className="hidden group-open:inline">{t.fairness.hideRescued(report.rescued_tokens.length)}</span>
          </summary>
          <div className="mt-3">
            <RescueList
              tokens={report.rescued_tokens}
              matchedExactCount={report.rigid_baseline.matched_exact_terms.length}
            />
          </div>
        </details>
      )}
    </section>
  );
}
