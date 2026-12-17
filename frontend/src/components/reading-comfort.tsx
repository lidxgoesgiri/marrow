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
import { useT } from "@/lib/i18n";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { speak, stopSpeaking, useSpeech } from "@/lib/speech";

export function ReadingComfort() {
  const prefs = usePrefs();
  const { t, ttsLang } = useT();
  const { supported, speaking } = useSpeech("page");

  return (
    <Sheet onOpenChange={(open) => open && void checkServer()}>
      <SheetTrigger asChild>
        <Button variant="outline" className="min-w-11">
          <BookOpenText aria-hidden />
          {/* Phones show the icon alone; the name stays for screen readers. */}
          <span className="sr-only sm:not-sr-only">{t.comfort.trigger}</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="overflow-y-auto overscroll-contain text-base data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="px-5 pt-5">
          <SheetTitle className="text-xl font-bold">{t.comfort.title}</SheetTitle>
          <SheetDescription className="text-base text-muted-foreground">
            {t.comfort.description}
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-7 px-5 pb-8">
          <ChoiceGroup
            label={t.comfort.language}
            value={prefs.lang}
            onChange={(lang) => setPrefs({ lang })}
            options={[
              { value: "en", label: t.comfort.langEn, hint: t.comfort.langEnHint },
              { value: "id", label: t.comfort.langId, hint: t.comfort.langIdHint },
            ]}
          />
          <ChoiceGroup
            label={t.comfort.colors}
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme })}
            options={[
              { value: "paper", label: t.comfort.paper, hint: t.comfort.paperHint },
              { value: "contrast", label: t.comfort.contrast, hint: t.comfort.contrastHint },
            ]}
          />
          <ChoiceGroup
            label={t.comfort.textSize}
            value={prefs.text}
            onChange={(text) => setPrefs({ text })}
            // Three pills need about 20.5rem; with less room (large text on a phone) they stack.
            className="@min-[20.5rem]:grid-cols-3"
            options={[
              { value: "100", label: "100%" },
              { value: "115", label: "115%" },
              { value: "130", label: "130%" },
            ]}
          />
          <ChoiceGroup
            label={t.comfort.font}
            value={prefs.font}
            onChange={(font) => setPrefs({ font })}
            options={[
              { value: "atkinson", label: t.comfort.atkinson, hint: t.comfort.atkinsonHint },
              { value: "system", label: t.comfort.systemFont },
            ]}
          />

          <section className="grid gap-2" aria-labelledby="comfort-listen">
            <h3 id="comfort-listen" className="font-bold">
              {t.comfort.listen}
            </h3>
            {supported ? (
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  if (speaking) return stopSpeaking();
                  const text = document.getElementById("main")?.innerText ?? "";
                  speak("page", text, ttsLang);
                }}
              >
                {speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                {speaking ? t.comfort.stopReading : t.comfort.readPage}
              </Button>
            ) : (
              <p className="text-muted-foreground">{t.comfort.noTts}</p>
            )}
          </section>

          <section className="grid gap-2" aria-labelledby="comfort-connection">
            <h3 id="comfort-connection" className="font-bold">
              {t.comfort.connection}
            </h3>
            <ConnectionBadge className="w-fit" />
            <p className="text-muted-foreground">{t.comfort.connectionHint}</p>
          </section>

          <section className="grid gap-2" aria-labelledby="comfort-device">
            <h3 id="comfort-device" className="font-bold">
              {t.comfort.sharedDevice}
            </h3>
            <p className="text-muted-foreground">{t.comfort.sharedDeviceHint}</p>
            <WipeDeviceButton />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
