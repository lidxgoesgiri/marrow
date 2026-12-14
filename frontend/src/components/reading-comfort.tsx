"use client";

import { BookOpenText, Square, Volume2 } from "lucide-react";
import { ChoiceGroup } from "@/components/choice-group";
import { ConnectionBadge } from "@/components/connection-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { WipeDeviceButton } from "@/components/wipe-device";
import { checkServer } from "@/lib/connection";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { speak, stopSpeaking, useSpeech } from "@/lib/speech";

export function ReadingComfort() {
  const prefs = usePrefs();
  const { supported, speaking } = useSpeech("page");

  return (
    <Sheet onOpenChange={(open) => open && void checkServer()}>
      <SheetTrigger asChild>
        <Button variant="outline">
          <BookOpenText aria-hidden />
          Reading comfort
        </Button>
      </SheetTrigger>
      <SheetContent className="overflow-y-auto text-base data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="px-5 pt-5">
          <SheetTitle className="text-xl font-bold">Reading comfort</SheetTitle>
          <SheetDescription className="text-base text-muted-foreground">
            Changes apply right away and stay on this device.
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-7 px-5 pb-8">
          <ChoiceGroup
            label="Colors"
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme })}
            options={[
              { value: "paper", label: "Warm paper", hint: "Soft off-white, less glare" },
              { value: "contrast", label: "High contrast", hint: "White and yellow on black" },
            ]}
          />
          <ChoiceGroup
            label="Text size"
            value={prefs.text}
            onChange={(text) => setPrefs({ text })}
            className="grid-cols-3"
            options={[
              { value: "100", label: "100%" },
              { value: "115", label: "115%" },
              { value: "130", label: "130%" },
            ]}
          />
          <ChoiceGroup
            label="Font"
            value={prefs.font}
            onChange={(font) => setPrefs({ font })}
            options={[
              { value: "atkinson", label: "Atkinson Hyperlegible", hint: "Letters shaped to be hard to confuse" },
              { value: "system", label: "This device's usual font" },
            ]}
          />

          <section className="grid gap-2" aria-labelledby="comfort-listen">
            <h3 id="comfort-listen" className="font-bold">
              Listen
            </h3>
            {supported ? (
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  if (speaking) return stopSpeaking();
                  const text = document.getElementById("main")?.innerText ?? "";
                  speak("page", text);
                }}
              >
                {speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                {speaking ? "Stop reading" : "Read this page aloud"}
              </Button>
            ) : (
              <p className="text-muted-foreground">Read aloud is not available in this browser.</p>
            )}
          </section>

          <section className="grid gap-2" aria-labelledby="comfort-connection">
            <h3 id="comfort-connection" className="font-bold">
              Connection
            </h3>
            <ConnectionBadge className="w-fit" />
            <p className="text-muted-foreground">
              Grading, fixing gaps, and downloads keep working without internet.
            </p>
          </section>

          <section className="grid gap-2" aria-labelledby="comfort-device">
            <h3 id="comfort-device" className="font-bold">
              Shared device
            </h3>
            <p className="text-muted-foreground">
              Using a school or family computer? Erase what Marrow saved before you leave.
            </p>
            <WipeDeviceButton />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
