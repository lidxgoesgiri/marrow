import Link from "next/link";
import { Camera, KeyRound, Scale, WifiOff } from "lucide-react";
import { FairnessWidget } from "@/components/fairness-widget";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { findPack, personas } from "@/lib/engine";
import { CHANNEL } from "@/lib/labels";

const STEPS = [
  { title: "Read", body: "Pick a short lesson or paste your own notes. Listen to it if that helps." },
  { title: "Recall", body: "Hide the notes. Type, speak, or photograph what you remember." },
  { title: "Rate your confidence", body: "Say how sure you feel before you see a grade." },
  { title: "See results and fix gaps", body: "Compare both grades, then practice the ideas you missed." },
];

const PROOFS = [
  {
    icon: WifiOff,
    title: "Works offline",
    body: "Grading, gap practice, and downloads run in your browser when the connection drops.",
  },
  {
    icon: KeyRound,
    title: "No login, easy to wipe",
    body: "Nothing to sign up for. One button erases everything Marrow saved on a shared device.",
  },
  {
    icon: Camera,
    title: "Paper, keyboard, or voice",
    body: "Recall the way that suits you. A photo becomes text you can correct before grading.",
  },
  {
    icon: Scale,
    title: "Honest about limits",
    body: "We list what Marrow cannot do yet, with the tests behind every claim.",
  },
];

export default function Home() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-start gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:pt-14">
        <div className="max-w-xl lg:pt-6">
          <h1 className="text-[clamp(1.5rem,9vw,2.25rem)] font-extrabold sm:text-5xl lg:text-6xl">
            Grade understanding, not spelling or neatness.
          </h1>
          <p className="mt-5 text-lg text-muted-foreground sm:text-xl">
            Recall a lesson on paper, by keyboard, or by voice. Marrow checks the ideas you
            remembered and shows every word it read for meaning. Free, offline, and no login.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/studio">Start a study session</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/studio?persona=maya">Try Maya&rsquo;s sample</Link>
            </Button>
          </div>
        </div>
        <FairnessWidget />
      </section>

      <section aria-labelledby="personas" className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="personas" className="text-3xl font-extrabold">
            Try a synthetic learner
          </h2>
          <p className="mt-2 max-w-[65ch] text-muted-foreground">
            Each sample opens a full study session with results you can edit and fix. The
            learners and their words are invented for this demo.
          </p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {personas().map((p) => (
              <li key={p.id} className="flex flex-col rounded-xl border bg-card p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-xl font-bold">{p.name}</h3>
                  <Badge variant="outline" className="border-border-strong">
                    Synthetic sample
                  </Badge>
                </div>
                <p className="mt-1 font-bold text-muted-foreground">{p.profile}</p>
                <p className="mt-3 flex-1">{p.story}</p>
                <dl className="mt-4 grid gap-1 border-t pt-3 text-sm">
                  <div className="flex gap-2">
                    <dt className="text-muted-foreground">Lesson</dt>
                    <dd className="font-bold">{findPack(p.study_pack_id)?.subject}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-muted-foreground">Recall</dt>
                    <dd className="font-bold">{CHANNEL[p.channel]}</dd>
                  </div>
                </dl>
                <Button asChild variant="outline" className="mt-4">
                  <Link href={`/studio?persona=${p.id}`}>Open {p.name}&rsquo;s session</Link>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="steps" className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="steps" className="text-3xl font-extrabold">
            Four calm steps
          </h2>
          <ol className="mt-8 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t-2 border-foreground pt-4">
                <span aria-hidden className="tabular-nums block text-5xl font-extrabold text-primary">
                  {i + 1}
                </span>
                <h3 className="mt-2 text-lg font-bold">{s.title}</h3>
                <p className="mt-1 text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="constraints" className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="constraints" className="text-3xl font-extrabold">
            Built for real constraints
          </h2>
          <ul className="mt-8 grid gap-6 sm:grid-cols-2">
            {PROOFS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                  <Icon aria-hidden className="size-5" />
                </span>
                <div>
                  <h3 className="text-lg font-bold">{title}</h3>
                  <p className="mt-1 text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-8">
            <Link href="/limits" className="inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4">
              Read the accessibility evidence and known limits
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
