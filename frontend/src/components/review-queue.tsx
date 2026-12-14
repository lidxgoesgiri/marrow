"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WipeDeviceButton } from "@/components/wipe-device";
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
import { formatDay, plural } from "@/lib/labels";

export function ReviewQueue() {
  const device = useDevice();
  const today = todayIso();
  const sessions = activeSessions(device);
  const items = sessions
    .flatMap((s) => s.reviews.map((r) => ({ session: s, review: r })))
    .sort((a, b) => a.review.due_date.localeCompare(b.review.due_date));
  const due = items.filter((i) => !i.review.done && i.review.due_date <= today);
  const later = items.filter((i) => !i.review.done && i.review.due_date > today);
  const done = items.filter((i) => i.review.done);

  return (
    <div className="mx-auto grid max-w-4xl gap-12 px-4 py-8 sm:px-6 sm:py-10">
      <div>
        <h1 className="text-3xl font-extrabold">Review queue</h1>
        <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">
          Ideas you missed come back 3 and 7 days after a session. Practicing them from memory at
          spaced times helps them stick.
        </p>
      </div>

      <ProfileSwitcher profile={device.profile} profiles={Object.keys(device.profiles)} />

      {items.length === 0 ? (
        <div className="grid justify-items-start gap-4 rounded-xl border bg-card p-6">
          <p className="text-lg">
            No review reminders yet. Finish a study session in Studio to schedule day 3 and day 7
            practice.
          </p>
          <Button asChild>
            <Link href="/studio">Open Studio</Link>
          </Button>
        </div>
      ) : (
        <>
          <ReviewList title={`Due today (${due.length})`} empty="Nothing is due today." items={due} today={today} />
          <ReviewList title={`Coming up (${later.length})`} empty="Nothing else is scheduled." items={later} today={today} />
          {done.length > 0 && <ReviewList title={`Practiced (${done.length})`} empty="" items={done} today={today} />}
        </>
      )}

      {sessions.length > 0 && <SessionList sessions={sessions} />}

      <section aria-labelledby="device-heading" className="grid gap-3 border-t pt-8">
        <h2 id="device-heading" className="text-2xl font-bold">
          Shared device
        </h2>
        <p className="max-w-[65ch] text-muted-foreground">
          Everything on this page lives only in this browser. Nothing is sent anywhere. Erase it
          before you hand the device to someone else.
        </p>
        <div className="max-w-sm">
          <WipeDeviceButton />
        </div>
      </section>
    </div>
  );
}

function ProfileSwitcher({ profile, profiles }: { profile: string; profiles: string[] }) {
  const id = useId();
  const [name, setName] = useState("");
  const others = profiles.filter((p) => p !== profile);
  return (
    <section aria-labelledby={`${id}-h`} className="grid gap-4 rounded-xl border bg-card p-5">
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-xl font-bold">
        <UserRound aria-hidden className="size-5 text-primary" />
        Learner on this device: {profile}
      </h2>
      <p className="text-muted-foreground">
        Sharing a device? Each learner can keep a separate queue under a nickname. No password, so
        do not use it for anything private.
      </p>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map((p) => (
            <Button key={p} variant="outline" onClick={() => switchProfile(p)}>
              Switch to {p}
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
            Switch learner profile
          </label>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={40}
            autoComplete="off"
            placeholder="Nickname"
            onChange={(e) => setName(e.target.value)}
            className="w-full sm:w-64"
          />
        </div>
        <Button type="submit" variant="outline">
          Use this profile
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
                Day {review.interval_days} review ·{" "}
                {review.due_date === today ? "due today" : formatDay(review.due_date)}
              </p>
              <h3 className="text-lg font-bold">{review.label}</h3>
              <p>{review.prompt}</p>
              <p className="text-sm text-muted-foreground">From {session.packTitle}</p>
              <Button
                variant={review.done ? "ghost" : "outline"}
                className="w-fit"
                onClick={() => setReviewDone(session.id, review, !review.done)}
              >
                {!review.done && <CheckCircle2 aria-hidden />}
                {review.done ? "Mark as not practiced" : "I practiced this from memory"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SessionList({ sessions }: { sessions: SavedSession[] }) {
  return (
    <section aria-labelledby="sessions-heading" className="grid gap-4">
      <h2 id="sessions-heading" className="text-2xl font-bold">
        Saved sessions ({sessions.length})
      </h2>
      <ul className="grid gap-3">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5">
            <div>
              <h3 className="font-bold">{s.packTitle}</h3>
              <p className="tabular-nums text-muted-foreground">
                {new Date(s.savedAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })} · strict{" "}
                {s.rigidScore}% · Marrow {s.meaningScore}%
                {s.updatedScore != null && s.updatedScore !== s.meaningScore && ` · after fixes ${s.updatedScore}%`}
                {" · "}
                {plural(s.reviews.length, "reminder")}
              </p>
            </div>
            <Button variant="ghost" onClick={() => removeSession(s.id)}>
              <Trash2 aria-hidden />
              Remove<span className="sr-only"> {s.packTitle}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
