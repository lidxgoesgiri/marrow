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
import { useT } from "@/lib/i18n";
import { countSessions, useDevice, wipeDevice } from "@/lib/store";

/** Erases every Marrow key in this browser after an explicit, counted confirmation. */
export function WipeDeviceButton({ onDone }: { onDone?: () => void }) {
  const device = useDevice();
  const { t, lang } = useT();
  // Wiping resets the language too, so the confirmation keeps the one the learner just used.
  const [done, setDone] = useState<{ text: string; lang: string } | null>(null);
  const sessions = countSessions(device);
  const what = sessions === 0 ? t.wipe.titleEmpty : t.wipe.titleSessions(sessions);

  return (
    <div className="grid gap-2">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" className="w-full justify-start">
            <Trash2 aria-hidden />
            {t.wipe.trigger}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent className="max-w-md sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold">{what}</AlertDialogTitle>
            <AlertDialogDescription className="text-base text-muted-foreground">
              {t.wipe.body}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.wipe.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const message = { text: t.wipe.done, lang };
                wipeDevice();
                setDone(message);
                onDone?.();
              }}
            >
              {t.wipe.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p role="status" lang={done?.lang} className="text-sm text-muted-foreground">
        {done?.text}
      </p>
    </div>
  );
}
