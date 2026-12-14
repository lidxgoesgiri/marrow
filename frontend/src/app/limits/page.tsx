import type { Metadata } from "next";
import Link from "next/link";
import benchmark from "@/lib/evidence/benchmark.json";

export const metadata: Metadata = {
  title: "Accessibility and limits",
  description: "How Marrow answers the AccessED accessibility questions, with evidence, and what it cannot do yet.",
};

const QUESTIONS = [
  {
    q: "Can someone finish the main task with only a keyboard?",
    a: "Yes. Every control is a real button, link, or form field, or a radio group and tab list that follows the arrow-key pattern. A skip link comes first, focus rings are 3 pixels thick, and each new step moves focus to its heading.",
    evidence: [
      "An automated browser test opens Maya’s sample, fixes her blind spot, and downloads the proof using only the keyboard.",
      "Touch targets are at least 44 pixels tall. Nothing depends on drag, hover, or a time limit.",
    ],
  },
  {
    q: "Is it usable without relying on color or sound alone?",
    a: "Yes. Every status pairs an icon and a word with its color: Mastered, Partly explained, Blind spot. Read-aloud is optional, and everything it says is also on the screen.",
    evidence: [
      "All text meets WCAG 2.2 AA contrast; most pairs pass the stricter AAA level (7:1).",
      "A high-contrast mode (white and yellow on black) and three text sizes sit in Reading comfort.",
    ],
  },
  {
    q: "Are labels, instructions, and feedback clear?",
    a: "Each step does one job, says where you are (Step 2 of 4), and gives one plain instruction. Errors appear next to the field they are about and say how to fix it.",
    evidence: [
      "Feedback quotes the learner’s own sentence as proof. Marrow never writes an answer for them.",
      "Every rescued word shows the rule that allowed it, such as Spelled by sound or Indonesian or Spanish word.",
    ],
  },
  {
    q: "Does it work with slow internet, small screens, or shared devices?",
    a: "Yes. The grading rules run in the browser too, so a dropped connection never stops a session. There is no login, and one button erases everything Marrow saved on the device.",
    evidence: [
      "The browser engine reproduces the server’s results on all benchmark cases, checked by an automated parity test.",
      "Pages are checked at 320 and 375 pixels wide for sideways scrolling. The app keeps working from its offline cache after the first visit.",
    ],
  },
] as const;

const LIMITS = [
  "Reading handwriting online uses Google’s free Gemini service, which may use photos to improve its products. Marrow asks before sending a photo and offers on-device reading instead.",
  "On-device photo reading struggles with joined-up or messy handwriting. Always check the transcript before grading.",
  "Voice dictation depends on the browser: some browsers do not offer it, and some, like Chrome, send the audio to their own servers. Each recording listens for one language at a time.",
  "Marrow checks key terms and simple links between ideas, not full reasoning. It can miss a correct idea phrased in an unusual way, and it occasionally accepts a look-alike word (for example, “every” read as “energy”).",
  "Indonesian and Spanish support is a fixed list of 164 study words, chosen for the sample lessons.",
  "Automated checks find only part of all accessibility problems, and Marrow has not yet been tested with screen reader users.",
  "Every learner, recall, and photo in this demo is synthetic. Results signed by the server expire after 24 hours; after that, fixes continue on the device.",
];

export default function LimitsPage() {
  const { summary, suites } = benchmark;
  return (
    <div className="mx-auto grid max-w-4xl gap-14 px-4 py-8 sm:px-6 sm:py-10">
      <div>
        <h1 className="text-3xl font-extrabold sm:text-4xl">Accessibility and honest limits</h1>
        <p className="mt-3 max-w-[65ch] text-lg text-muted-foreground">
          AccessED Hacks asks every project five questions. Here are Marrow&rsquo;s answers, the
          checks behind them, and what Marrow cannot do yet.
        </p>
      </div>

      <ol className="grid gap-10">
        {QUESTIONS.map((item, i) => (
          <li key={item.q} className="grid gap-3 border-t-2 border-foreground pt-5">
            <h2 className="text-2xl font-bold">
              <span className="tabular-nums text-primary">{i + 1}. </span>
              {item.q}
            </h2>
            <p className="max-w-[65ch] text-lg">{item.a}</p>
            <ul className="grid max-w-[65ch] list-disc gap-1 pl-6 text-muted-foreground marker:text-primary">
              {item.evidence.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </li>
        ))}

        <li className="grid gap-4 border-t-2 border-foreground pt-5">
          <h2 className="text-2xl font-bold">
            <span className="tabular-nums text-primary">5. </span>
            What shows that learners actually learn?
          </h2>
          <p className="max-w-[65ch] text-lg">
            Marrow is built on two of the best-supported study habits, practice testing and
            spaced practice (Dunlosky and colleagues, 2013). Fairness is measured, not assumed: a
            benchmark of {summary.cases} synthetic recalls compares a strict spelling grader with
            Marrow, using the same answer key.
          </p>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[34rem] border-collapse text-left">
              <caption className="px-4 pt-4 text-left font-bold">
                {summary.passed} of {summary.cases} cases pass. Answers that should fail and passed
                anyway: {summary.anti_gaming_false_passes}.
              </caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className="px-4 py-3">Group of recalls</th>
                  <th scope="col" className="tabular-nums px-4 py-3 text-right">Cases</th>
                  <th scope="col" className="tabular-nums px-4 py-3 text-right">Strict grader</th>
                  <th scope="col" className="tabular-nums px-4 py-3 text-right">Marrow</th>
                </tr>
              </thead>
              <tbody>
                {suites.map((s) => (
                  <tr key={s.suite} className="border-b last:border-0">
                    <th scope="row" className="px-4 py-3 font-normal">{s.label}</th>
                    <td className="tabular-nums px-4 py-3 text-right">{s.cases}</td>
                    <td className="tabular-nums px-4 py-3 text-right">{s.mean_rigid}%</td>
                    <td className="tabular-nums px-4 py-3 text-right font-bold">{s.mean_meaning}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid max-w-[65ch] list-disc gap-1 pl-6 text-muted-foreground marker:text-primary">
            <li>Scores are averages per group. Correct spelling with missing ideas gets no extra credit.</li>
            <li>Fixing a blind spot right away raises mastery: Maya&rsquo;s sample goes from 85% to 100%.</li>
            <li>The confidence check shows over- and under-confidence, such as Sam feeling 90% sure of a 64% recall.</li>
          </ul>
        </li>
      </ol>

      <section aria-labelledby="limits-heading" className="grid gap-4">
        <h2 id="limits-heading" className="text-2xl font-bold">
          Known limits
        </h2>
        <ul className="grid max-w-[65ch] list-disc gap-2 pl-6 marker:text-primary">
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p>
          <Link href="/studio" className="inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4">
            Try it in the Studio
          </Link>
        </p>
      </section>
    </div>
  );
}
