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
import { CHANNEL, plural } from "@/lib/labels";

const maya = personas().find((p) => p.id === "maya")!;
const pack = findPack(maya.study_pack_id)!;

/** Maya's synthetic recall, graded twice on this device as you edit it. */
export function FairnessWidget() {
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

  // Announce the new scores once typing pauses, not on every keystroke.
  useEffect(() => {
    if (!editing) return;
    const t = setTimeout(
      () => setAnnounced(`Strict grader ${rigid}%. Marrow ${meaning}%.`),
      900,
    );
    return () => clearTimeout(t);
  }, [editing, rigid, meaning]);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id={`${id}-title`} className="text-xl font-bold">
            Maya&rsquo;s recall of {pack.subject.toLowerCase()}
          </h2>
          <p className="text-muted-foreground">
            {maya.profile} · {CHANNEL[maya.channel]}
          </p>
        </div>
        <Badge variant="outline" className="border-border-strong">
          Synthetic sample
        </Badge>
      </div>

      <div className="mt-4 border-t pt-4">
        {editing ? (
          <div className="grid gap-2">
            <label htmlFor={`${id}-text`} className="font-bold">
              Edit Maya&rsquo;s words. Both grades update as you type.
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
            rescued={report.rescued_tokens.map((t) => t.learner_token)}
            className="ruled rounded-lg bg-background px-3 py-2 text-lg"
          />
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => setEditing((v) => !v)}>
            {editing ? <Check aria-hidden /> : <PencilLine aria-hidden />}
            {editing ? "Done editing" : "Edit this text to test live"}
          </Button>
          {text !== maya.recall_text && (
            <Button variant="ghost" onClick={() => setText(maya.recall_text)}>
              Restore Maya&rsquo;s text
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
            See the {plural(report.rescued_tokens.length, "word")} Marrow read for meaning
          </summary>
          <div className="mt-3">
            <RescueList tokens={report.rescued_tokens} />
          </div>
        </details>
      )}
    </section>
  );
}
