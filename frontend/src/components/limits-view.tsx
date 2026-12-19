import { LimitsContent } from "@/components/limits-content";
import rules from "@/lib/demo/data/practice_rules.json";
import { bundledPacks } from "@/lib/engine";
import { LEXICON } from "@/lib/engine/normalize";

/** Counts the engine's own data at build time, so the page cannot drift from what it checks. */
export function LimitsView() {
  return (
    <LimitsContent
      relationChecked={Object.keys(rules).length}
      sampleQuestions={bundledPacks().reduce((n, pack) => n + pack.concepts.length, 0)}
      studyWords={LEXICON.size}
    />
  );
}
