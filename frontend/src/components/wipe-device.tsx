"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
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
import { countSessions, useDevice, wipeDevice } from "@/lib/store";

/** Erases every Marrow key in this browser after an explicit, counted confirmation. */
export function WipeDeviceButton({ onDone }: { onDone?: () => void }) {
  const device = useDevice();
  const [done, setDone] = useState(false);
  const sessions = countSessions(device);
  const what =
    sessions === 0
      ? "Erase reading settings and profiles from this browser?"
      : `Erase ${sessions} saved ${sessions === 1 ? "session" : "sessions"} from this browser?`;

  return (
    <div className="grid gap-2">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" className="w-full justify-start">
            <Trash2 aria-hidden />
            Clear shared device
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent className="max-w-md sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold">{what}</AlertDialogTitle>
            <AlertDialogDescription className="text-base text-muted-foreground">
              This removes review reminders, learner profiles, and reading settings saved by
              Marrow. It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                wipeDevice();
                setDone(true);
                onDone?.();
              }}
            >
              Erase device data
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p role="status" className="text-sm text-muted-foreground">
        {done ? "Marrow data was erased from this browser." : ""}
      </p>
    </div>
  );
}
