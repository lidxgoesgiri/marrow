"use client";

import { useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import { Check, PencilLine } from "lucide-react";
import { AnnotatedText } from "@/components/results/annotated-text";
import { RescueList } from "@/components/results/rescue-list";
import { ScoreDuel } from "@/components/results/score-duel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { auditRecall, findPack, personas } from "@/lib/engine";
import { useT } from "@/lib/i18n";

const maya = personas().find((p) => p.id === "maya")!;
const pack = findPack(maya.study_pack_id)!;

/** Maya's synthetic recall, graded twice on this device as you edit it. */
export function FairnessWidget() {
  const { t } = useT();
  const [text, setText] = useState(maya.recall_text);
  const [editing, setEditing] = useState(false);
  const [announced, setAnnounced] = useState("");
  const deferred = useDeferredValue(text);
  const report = useMemo(
    () => auditRecall(pack, deferred, maya.channel, maya.jol_confidence),
    [deferred],
  );
  const id = useId();
  const rigid = report.rigid_baseline.score;
  const meaning = report.meaning_score;
  const localizedSubject = (t.subjects[pack.subject] ?? pack.subject).toLowerCase();
  const mayaMeta = t.personas.maya;

  // Announce the new scores once typing pauses, not on every keystroke.
  useEffect(() => {
    if (!editing) return;
    const timer = setTimeout(
      () => setAnnounced(t.fairness.announced(rigid, meaning)),
      900,
    );
    return () => clearTimeout(timer);
  }, [editing, rigid, meaning, t.fairness]);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id={`${id}-title`} className="text-xl font-bold">
            {t.fairness.title(localizedSubject)}
          </h2>
          <p className="text-muted-foreground">
            {mayaMeta?.profile ?? maya.profile} · {t.labels.channel[maya.channel]}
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
              {t.fairness.editLabel}
            </label>
            <Textarea
              id={`${id}-text`}
              value={text}
              maxLength={3000}
              spellCheck={false}
              rows={5}
              onChange={(e) => setText(e.target.value)}
              className="ruled text-lg"
            />
          </div>
        ) : (
          <AnnotatedText
            text={deferred}
            rescued={report.rescued_tokens.map((tok) => tok.learner_token)}
            className="rounded-lg border bg-background px-4 py-3 text-lg leading-[1.85]"
          />
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={() => setEditing((v) => !v)}>
            {editing ? <Check aria-hidden /> : <PencilLine aria-hidden />}
            {editing ? t.fairness.doneEditing : t.fairness.editBtn}
          </Button>
          {text !== maya.recall_text && (
            <Button type="button" variant="ghost" onClick={() => setText(maya.recall_text)}>
              {t.fairness.restore}
            </Button>
          )}
        </div>
      </div>

      <ScoreDuel
        className="mt-5"
        rigid={rigid}
        meaning={meaning}
        penalized={report.rigid_baseline.penalized_tokens.length}
      />
      <p role="status" className="sr-only">
        {announced}
      </p>

      {report.rescued_tokens.length > 0 && (
        <details className="group mt-4">
          <summary className="flex min-h-11 cursor-pointer items-center rounded-md font-bold text-link underline underline-offset-4">
            {t.fairness.seeRescued(report.rescued_tokens.length)}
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
