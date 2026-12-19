"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  LoaderCircle,
  Trash2,
  UserRound,
} from "lucide-react";
import { ChoiceGroup } from "@/components/choice-group";
import { EditorialArt } from "@/components/illustrations";
import { Feedback } from "@/components/results/feedback";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WipeDeviceButton } from "@/components/wipe-device";
import type { RepairOutcome } from "@/lib/api/types";
import { useT } from "@/lib/i18n";
import {
  activeSessions,
  removeSession,
  saveSession,
  setReviewDone,
  switchProfile,
  todayIso,
  useDevice,
  type SavedReview,
  type SavedSession,
} from "@/lib/store";
import { cn } from "@/lib/utils";

const never = () => () => {};
// Cards per group before "Show more": enough to scan, few enough to move through with Tab.
const PAGE = 10;

type Strings = ReturnType<typeof useT>["t"];
const sessionTitle = (s: SavedSession, t: Strings) =>
  s.sampleName ? t.review.sampleTitle(s.packTitle, s.sampleName) : s.packTitle;

type Reminder = { session: SavedSession; review: SavedReview };
export type QueueItem = Reminder & { copies: Reminder[] };
type Group = "due" | "later" | "done";
const GROUPS: Group[] = ["due", "later", "done"];

/**
 * Reminders by status, earliest first. The same question on the same day, saved by more than
 * one session, is one card, shown from the learner's own session before a sample.
 */
export function queueGroups(sessions: SavedSession[], today: string): Record<Group, QueueItem[]> {
  const groups: Record<Group, QueueItem[]> = { due: [], later: [], done: [] };
  const cards = new Map<string, QueueItem>();
  const reminders = sessions
    .flatMap((session) => session.reviews.map((review) => ({ session, review })))
    .sort(
      (a, b) =>
        a.review.due_date.localeCompare(b.review.due_date) ||
        Number(Boolean(a.session.sampleName)) - Number(Boolean(b.session.sampleName)),
    );
  for (const reminder of reminders) {
    const { review } = reminder;
    const group: Group = review.done ? "done" : review.due_date <= today ? "due" : "later";
    const key = [group, review.due_date, review.prompt].join("\0");
    const card = cards.get(key);
    if (card) {
      card.copies.push(reminder);
    } else {
      const item = { ...reminder, copies: [reminder] };
      cards.set(key, item);
      groups[group].push(item);
    }
  }
  return groups;
}

/**
 * The results page's practice check, run on a fresh result for the lesson: does this answer on
 * its own close the idea? null when the lesson or the idea is no longer in Marrow.
 */
export async function checkReviewAnswer(
  packId: string,
  conceptId: string,
  answer: string,
): Promise<{ outcome: RepairOutcome; hint: string } | null> {
  const engine = await import("@/lib/engine");
  const pack = engine.findPack(packId);
  const concept = pack?.concepts.find((c) => c.id === conceptId);
  if (!pack || !concept) return null;
  const report = engine.auditRecall(pack, "", "keyboard", 50);
  const { outcomes } = engine.applyRepairs(
    {
      pack,
      lesson_source: "bundled",
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    },
    [{ concept_id: conceptId, answer_text: answer }],
  );
  return { outcome: outcomes[0], hint: concept.micro_check.plain_hint };
}

/** Takes these reminders out of their sessions; the sessions and their scores stay. */
function removeReminders(copies: Reminder[]) {
  const gone = new Set(copies.map((c) => c.review));
  for (const session of new Set(copies.map((c) => c.session))) {
    saveSession({ ...session, reviews: session.reviews.filter((r) => !gone.has(r)) });
  }
}

export function ReviewQueue() {
  const device = useDevice();
  const { t, formatDay } = useT();
  // The prerendered page knows neither the saved reviews nor the language. Keep it unpainted
  // until hydration so the swap to the real queue does not shift the page.
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  const [filter, setFilter] = useState<"all" | Group>("all");
  const [status, setStatus] = useState("");
  const today = todayIso();
  // Newest first by save time, so removing a reminder (which saves its session again) keeps the order.
  const sessions = [...activeSessions(device)].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const groups = queueGroups(sessions, today);
  const total = GROUPS.reduce((n, g) => n + groups[g].length, 0);
  const next = groups.due.length ? t.review.nextToday : groups.later[0] && formatDay(groups.later[0].review.due_date);
  const titles = { due: t.review.dueToday, later: t.review.comingUp, done: t.review.done };
  const empty = { due: t.review.dueEmpty, later: t.review.comingEmpty, done: t.review.doneEmpty };

  return (
    <div className={cn("mx-auto grid max-w-4xl gap-12 px-4 py-8 sm:px-6 sm:py-10", !hydrated && "invisible")}>
      <div>
        <h1 className="text-3xl font-extrabold sm:text-4xl">{t.review.h1}</h1>
        <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">{t.review.lead}</p>
        {total > 0 && (
          <p className="mt-4 flex items-center gap-2 text-lg font-bold">
            <CalendarClock aria-hidden className="size-5 shrink-0 text-primary" />
            {next ? t.review.nextReview(next) : t.review.allDone}
          </p>
        )}
      </div>

      <ProfileSwitcher profile={device.profile} profiles={Object.keys(device.profiles)} />

      {total === 0 ? (
        <div className="grid items-center gap-6 rounded-2xl border bg-card p-6 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="grid justify-items-start gap-4">
            <p className="text-lg">{t.review.emptyBody}</p>
            <Button asChild>
              <Link href="/studio">
                {t.review.openStudio}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
          <EditorialArt kind="review" decorative />
        </div>
      ) : (
        <div className="grid gap-8">
          <ChoiceGroup
            label={t.review.filterLabel}
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: t.review.filterAll(total) },
              ...GROUPS.map((g) => ({ value: g, label: titles[g](groups[g].length) })),
            ]}
            className="grid-cols-2 sm:grid-cols-4"
          />
          {GROUPS.filter((g) => filter === "all" || filter === g).map((g) => (
            <ReviewGroup
              // A new filter starts its groups fresh: open, and back to the first page.
              key={`${filter}-${g}`}
              title={titles[g](groups[g].length)}
              empty={empty[g]}
              items={groups[g]}
              today={today}
              startOpen={filter === g || g !== "done"}
              onStatus={setStatus}
            />
          ))}
        </div>
      )}
      {/* Mounted empty: says what happened to a card that just left its group. */}
      <p role="status" className="sr-only">
        {status}
      </p>

      {sessions.length > 0 && <SessionList sessions={sessions} />}

      <section aria-labelledby="device-heading" className="grid gap-3 border-t pt-8">
        <h2 id="device-heading" className="text-2xl font-bold">
          {t.review.sharedTitle}
        </h2>
        <p className="max-w-[65ch] text-muted-foreground">{t.review.sharedBody}</p>
        <div className="max-w-sm">
          <WipeDeviceButton />
        </div>
      </section>
    </div>
  );
}

function ProfileSwitcher({ profile, profiles }: { profile: string; profiles: string[] }) {
  const id = useId();
  const { t, displayProfile } = useT();
  const [name, setName] = useState("");
  const [empty, setEmpty] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const others = profiles.filter((p) => p !== profile);
  return (
    <section aria-labelledby={`${id}-h`} className="grid gap-4 rounded-xl border bg-card p-5">
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-xl font-bold">
        <UserRound aria-hidden className="size-5 text-primary" />
        {t.review.profileHeading(displayProfile(profile))}
      </h2>
      <p className="text-muted-foreground">{t.review.profileDesc}</p>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map((p) => (
            <Button key={p} type="button" variant="outline" onClick={() => switchProfile(p)}>
              {t.review.switchTo(displayProfile(p))}
            </Button>
          ))}
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setEmpty(true);
            inputRef.current?.focus();
            return;
          }
          switchProfile(name);
          setName("");
        }}
      >
        <div className="grid w-full gap-2 sm:w-auto">
          <label htmlFor={`${id}-name`} className="font-bold">
            {t.review.switchLabel}
          </label>
          <Input
            ref={inputRef}
            id={`${id}-name`}
            value={name}
            maxLength={40}
            autoComplete="off"
            placeholder={t.review.nicknamePlaceholder}
            aria-invalid={empty || undefined}
            aria-describedby={`${id}-err`}
            onChange={(e) => {
              setName(e.target.value);
              setEmpty(false);
            }}
            className="w-full sm:w-64"
          />
          <p id={`${id}-err`} role="alert" className="font-bold text-penalty empty:sr-only">
            {empty ? t.review.errEmptyName : ""}
          </p>
        </div>
        <Button type="submit" variant="outline">
          {t.review.useProfile}
        </Button>
      </form>
    </section>
  );
}

function ReviewGroup({
  title,
  empty,
  items,
  today,
  startOpen,
  onStatus,
}: {
  title: string;
  empty: string;
  items: QueueItem[];
  today: string;
  startOpen: boolean;
  onStatus: (message: string) => void;
}) {
  const id = useId();
  const { t } = useT();
  const [open, setOpen] = useState(startOpen);
  const [shown, setShown] = useState(PAGE);
  // The card to focus after the list changes: the first new one after "Show more", or the one
  // that took the place of a card that left, so keyboard focus never drops to the page top.
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    const at = focusAt.current;
    if (at === null) return;
    focusAt.current = null;
    (document.getElementById(`${id}-${Math.min(at, items.length - 1)}`) ?? document.getElementById(`${id}-toggle`))?.focus();
  }, [id, items.length, shown]);

  return (
    <section aria-labelledby={`${id}-toggle`} className="grid gap-4">
      <h2 className="text-2xl font-bold">
        <button
          id={`${id}-toggle`}
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 items-center gap-2 rounded-md text-left"
        >
          <ChevronDown aria-hidden className={cn("size-6 shrink-0 transition-transform", !open && "-rotate-90")} />
          {title}
        </button>
      </h2>
      <div id={`${id}-list`} hidden={!open} className="grid gap-3">
        {items.length === 0 ? (
          <p className="text-muted-foreground">{empty}</p>
        ) : (
          <>
            <ul className="grid gap-3">
              {items.slice(0, shown).map((item, i) => (
                <ReviewCard
                  key={`${item.session.id}-${item.review.concept_id}-${item.review.interval_days}`}
                  item={item}
                  today={today}
                  headingId={`${id}-${i}`}
                  onLeave={() => (focusAt.current = i)}
                  onStatus={onStatus}
                />
              ))}
            </ul>
            {items.length > shown && (
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                onClick={() => {
                  focusAt.current = shown;
                  setShown((n) => n + PAGE);
                }}
              >
                {t.review.showMore(items.length - shown)}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function ReviewCard({
  item,
  today,
  headingId,
  onLeave,
  onStatus,
}: {
  item: QueueItem;
  today: string;
  headingId: string;
  onLeave: () => void;
  onStatus: (message: string) => void;
}) {
  const { session, review, copies } = item;
  const id = useId();
  const { t, lang, formatDay, question } = useT();
  const [early, setEarly] = useState(false);
  const [matched, setMatched] = useState(false);
  const due = !review.done && (review.due_date <= today || early);
  const asked = question(review.prompt);
  const shown = asked ?? review.prompt;
  // Only a sample lesson is English text; one built from the learner's notes keeps the page language.
  const english = lang === "id" && Boolean(session.packId);
  // Every action names its question, so a list of buttons read out of context still says which card.
  const named = (action: string) => `${action}: ${shown}`;

  // Choosing to practice early opens the card's answer box: take focus there.
  useEffect(() => {
    if (early) document.getElementById(session.packId ? `${id}-answer` : `${id}-done`)?.focus();
  }, [early, id, session.packId]);

  function mark(done: boolean) {
    onLeave();
    for (const copy of copies) setReviewDone(copy.session.id, copy.review, done);
    onStatus((done ? t.review.markedDone : t.review.markedNotDone)(shown));
  }

  return (
    <li className="grid gap-3 rounded-xl border bg-card p-5">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-muted-foreground">
        <CalendarClock aria-hidden className="size-4" />
        {t.review.dayReview(review.interval_days)} ·{" "}
        {review.due_date === today ? t.review.dueTodayBadge : formatDay(review.due_date)}
        {/* The "(sample: …)" title below already says it in words. */}
        {session.sampleName && (
          <Badge aria-hidden variant="outline">
            {t.review.sampleBadge}
          </Badge>
        )}
      </p>
      <h3 id={headingId} tabIndex={-1} className="text-lg font-bold" lang={english && !asked ? "en" : undefined}>
        {shown}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t.review.fromSession(sessionTitle(session, t))}
        {copies.length > 1 && ` ${t.review.alsoIn(copies.length - 1)}`}
      </p>
      {due &&
        (session.packId ? (
          <ReviewCheck
            id={`${id}-answer`}
            packId={session.packId}
            review={review}
            labelledBy={headingId}
            named={named}
            onMatched={setMatched}
          />
        ) : (
          <p className="max-w-[65ch]">{t.review.notesSelfCheck}</p>
        ))}
      <details className="w-fit">
        <summary
          aria-label={named(t.review.compare)}
          className="min-h-11 cursor-pointer content-center font-bold text-primary underline-offset-4 hover:underline"
        >
          {t.review.compare}
        </summary>
        <p className="mt-1" lang={english ? "en" : undefined}>
          {review.label}
        </p>
      </details>
      <div className="flex flex-wrap gap-2">
        {review.done ? (
          <Button
            type="button"
            variant="ghost"
            className="w-fit"
            aria-label={named(t.review.markNotDone)}
            onClick={() => mark(false)}
          >
            {t.review.markNotDone}
          </Button>
        ) : due ? (
          <Button
            id={`${id}-done`}
            type="button"
            variant={matched ? "default" : "outline"}
            className="w-fit"
            aria-label={named(t.review.markDone)}
            onClick={() => mark(true)}
          >
            <CheckCircle2 aria-hidden />
            {t.review.markDone}
          </Button>
        ) : (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" className="w-fit" aria-label={named(t.review.practiceEarly)}>
                {t.review.practiceEarly}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="text-lg font-bold">{t.review.earlyTitle}</AlertDialogTitle>
                <AlertDialogDescription className="text-base text-muted-foreground">
                  {t.review.earlyBody(formatDay(review.due_date))}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.review.earlyCancel}</AlertDialogCancel>
                <AlertDialogAction onClick={() => setEarly(true)}>{t.review.earlyConfirm}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        <Button asChild variant="ghost" className="w-fit">
          <Link
            href={session.packId ? `/studio?pack=${session.packId}` : "/studio"}
            aria-label={`${session.packId ? t.review.practiceInStudio : t.review.practiceNotesInStudio}: ${sessionTitle(session, t)}`}
          >
            {session.packId ? t.review.practiceInStudio : t.review.practiceNotesInStudio}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="w-fit text-destructive hover:text-destructive"
              aria-label={named(t.review.remove)}
            >
              <Trash2 aria-hidden />
              {t.review.remove}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-lg font-bold">{t.review.removeReminderTitle}</AlertDialogTitle>
              <AlertDialogDescription className="text-base text-muted-foreground">
                {t.review.removeReminderBody(formatDay(review.due_date))}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t.review.removeCancel}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  onLeave();
                  removeReminders(copies);
                  onStatus(t.review.reminderRemoved(shown));
                }}
              >
                {t.review.removeReminderConfirm}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </li>
  );
}

/** An optional answer from memory, checked the way the results page checks a practice answer. */
function ReviewCheck({
  id,
  packId,
  review,
  labelledBy,
  named,
  onMatched,
}: {
  id: string;
  packId: string;
  review: SavedReview;
  labelledBy: string;
  named: (action: string) => string;
  onMatched: (matched: boolean) => void;
}) {
  const { t } = useT();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Awaited<ReturnType<typeof checkReviewAnswer>> | "unavailable">(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const matched = verdict !== null && verdict !== "unavailable" && verdict.outcome.status_after === "mastered";

  async function submit() {
    // One word can fill the blank of a fill-in question: "transpiration". A formula counts each
    // letter: "I = V / R".
    const words = answer.match(answer.includes("=") ? /[\p{L}\p{N}]+/gu : /[\p{L}\p{N}]{2,}/gu);
    if ((words?.length ?? 0) < (review.prompt.includes("[blank]") ? 1 : 2)) {
      setError(t.studio.results.repairShortErr);
      answerRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await checkReviewAnswer(packId, review.concept_id, answer);
      setVerdict(res ?? "unavailable");
      onMatched(res?.outcome.status_after === "mastered");
    } catch {
      setError(t.studio.errRepair);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Textarea
        ref={answerRef}
        id={id}
        aria-labelledby={labelledBy}
        rows={2}
        maxLength={1000}
        spellCheck={false}
        placeholder={t.review.answerPlaceholder}
        value={answer}
        onChange={(e) => {
          setAnswer(e.target.value);
          if (error) setError(null);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="ruled text-lg"
      />
      {/* Mounted empty so screen readers already watch it when the error text arrives. */}
      <p id={`${id}-error`} role="alert" className="font-bold text-penalty empty:sr-only">
        {error}
      </p>
      <Button
        type="submit"
        variant="outline"
        className="w-fit"
        disabled={busy}
        aria-label={named(busy ? t.studio.results.checkingAnswer : t.studio.results.checkAnswer)}
      >
        {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
        {busy ? t.studio.results.checkingAnswer : t.studio.results.checkAnswer}
      </Button>
      <div role="status">
        {verdict === "unavailable" ? (
          <p>{t.review.checkUnavailable}</p>
        ) : (
          verdict && (
            <Feedback
              text={verdict.outcome.feedback}
              className={matched ? "font-bold" : undefined}
              question={matched ? null : review.prompt}
              hint={verdict.hint}
              bundled
            />
          )
        )}
      </div>
    </form>
  );
}

function SessionList({ sessions }: { sessions: SavedSession[] }) {
  const { t, formatShortDate } = useT();

  return (
    <section aria-labelledby="sessions-heading" className="grid gap-4">
      <h2 id="sessions-heading" className="text-2xl font-bold">
        {t.review.savedSessions(sessions.length)}
      </h2>
      <ul className="grid gap-3">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5">
            <div>
              <h3 className="flex flex-wrap items-center gap-2 font-bold">
                {sessionTitle(s, t)}
                {s.sampleName && (
                  <Badge aria-hidden variant="outline">
                    {t.review.sampleBadge}
                  </Badge>
                )}
              </h3>
              <p className="tabular-nums text-muted-foreground">
                {t.review.sessionSummary(
                  formatShortDate(s.savedAt),
                  s.rigidScore,
                  s.meaningScore,
                  s.updatedScore,
                  s.reviews.length,
                )}
              </p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="ghost" className="text-destructive hover:text-destructive">
                  <Trash2 aria-hidden />
                  {t.review.remove}
                  <span className="sr-only"> {sessionTitle(s, t)}</span>
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-lg font-bold">
                    {t.review.removeTitle(sessionTitle(s, t))}
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-base text-muted-foreground">
                    {t.review.removeBody(s.reviews.length)}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t.review.removeCancel}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => removeSession(s.id)}>
                    {t.review.removeConfirm}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </li>
        ))}
      </ul>
    </section>
  );
}
