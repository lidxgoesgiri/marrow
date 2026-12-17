"use client";

import { useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2, Trash2, UserRound } from "lucide-react";
import { EditorialArt } from "@/components/illustrations";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WipeDeviceButton } from "@/components/wipe-device";
import { useT } from "@/lib/i18n";
import {
  activeSessions,
  removeSession,
  setReviewDone,
  switchProfile,
  todayIso,
  useDevice,
  type SavedReview,
  type SavedSession,
} from "@/lib/store";
import { cn } from "@/lib/utils";

const never = () => () => {};

type Strings = ReturnType<typeof useT>["t"];
const sessionTitle = (s: SavedSession, t: Strings) =>
  s.sampleName ? t.review.sampleTitle(s.packTitle, s.sampleName) : s.packTitle;

export function ReviewQueue() {
  const device = useDevice();
  const { t } = useT();
  // The prerendered page knows neither the saved reviews nor the language. Keep it unpainted
  // until hydration so the swap to the real queue does not shift the page.
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  const today = todayIso();
  const sessions = activeSessions(device);
  const items = sessions
    .flatMap((s) => s.reviews.map((r) => ({ session: s, review: r })))
    .sort((a, b) => a.review.due_date.localeCompare(b.review.due_date));
  const due = items.filter((i) => !i.review.done && i.review.due_date <= today);
  const later = items.filter((i) => !i.review.done && i.review.due_date > today);
  const done = items.filter((i) => i.review.done);

  return (
    <div className={cn("mx-auto grid max-w-4xl gap-12 px-4 py-8 sm:px-6 sm:py-10", !hydrated && "invisible")}>
      <div>
        <h1 className="text-3xl font-extrabold sm:text-4xl">{t.review.h1}</h1>
        <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">{t.review.lead}</p>
      </div>

      <ProfileSwitcher profile={device.profile} profiles={Object.keys(device.profiles)} />

      {items.length === 0 ? (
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
        <>
          <ReviewList title={t.review.dueToday(due.length)} empty={t.review.dueEmpty} items={due} today={today} />
          <ReviewList title={t.review.comingUp(later.length)} empty={t.review.comingEmpty} items={later} today={today} />
          {done.length > 0 && <ReviewList title={t.review.practiced(done.length)} empty="" items={done} today={today} />}
        </>
      )}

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
          if (name.trim()) switchProfile(name);
          setName("");
        }}
      >
        <div className="grid w-full gap-2 sm:w-auto">
          <label htmlFor={`${id}-name`} className="font-bold">
            {t.review.switchLabel}
          </label>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={40}
            autoComplete="off"
            placeholder={t.review.nicknamePlaceholder}
            onChange={(e) => setName(e.target.value)}
            className="w-full sm:w-64"
          />
        </div>
        <Button type="submit" variant="outline">
          {t.review.useProfile}
        </Button>
      </form>
    </section>
  );
}

function ReviewList({
  title,
  empty,
  items,
  today,
}: {
  title: string;
  empty: string;
  items: { session: SavedSession; review: SavedReview }[];
  today: string;
}) {
  const id = useId();
  const { t, lang, formatDay, question } = useT();
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <h2 id={id} className="text-2xl font-bold">
        {title}
      </h2>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="grid gap-3">
          {items.map(({ session, review }) => (
            <li
              key={`${session.id}-${review.concept_id}-${review.interval_days}`}
              className="grid gap-2 rounded-xl border bg-card p-5"
            >
              <p className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
                <CalendarClock aria-hidden className="size-4" />
                {t.review.dayReview(review.interval_days)} ·{" "}
                {review.due_date === today ? t.review.dueTodayBadge : formatDay(review.due_date)}
              </p>
              {/* Only a sample lesson is English text; one built from the learner's notes keeps the page language. */}
              <h3
                className="text-lg font-bold"
                lang={lang === "id" && session.packId && !question(review.prompt) ? "en" : undefined}
              >
                {question(review.prompt) ?? review.prompt}
              </h3>
              <details className="w-fit">
                <summary className="min-h-11 cursor-pointer content-center font-bold text-primary underline-offset-4 hover:underline">
                  {t.review.compare}
                </summary>
                <p className="mt-1" lang={lang === "id" && session.packId ? "en" : undefined}>
                  {review.label}
                </p>
              </details>
              <p className="text-sm text-muted-foreground">{t.review.fromSession(sessionTitle(session, t))}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={review.done ? "ghost" : "outline"}
                  className="w-fit"
                  onClick={() => setReviewDone(session.id, review, !review.done)}
                >
                  {!review.done && <CheckCircle2 aria-hidden />}
                  {review.done ? t.review.markUnpracticed : t.review.markPracticed}
                </Button>
                <Button asChild variant="ghost" className="w-fit">
                  <Link href={session.packId ? `/studio?pack=${session.packId}` : "/studio"}>
                    {session.packId ? t.review.practiceInStudio : t.review.practiceNotesInStudio}
                    <ArrowRight aria-hidden />
                  </Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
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
              <h3 className="font-bold">{sessionTitle(s, t)}</h3>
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
