"use client";

import type { AntiGamingFlag, Channel, ConceptStatus, RescueReason } from "@/lib/api/types";
import { usePrefs, type Locale } from "@/lib/prefs";
import { feedbackEn, feedbackId } from "@/lib/feedback-id";
import { practiceId } from "@/lib/practice-id";

export type { Locale };

export const MESSAGES = {
  en: {
    localeTag: "en-US",
    close: "Close",
    ttsLang: "en-US",
    skipToMain: "Skip to main content",
    pageTitles: {
      "/": "Marrow | Practice recall with spelling support",
      "/studio": "Study session · Marrow",
      "/review": "Review queue · Marrow",
      "/limits": "Accessibility & limits · Marrow",
    },
    nav: {
      ariaLabel: "Main",
      studio: "Studio",
      review: "Review",
      limits: "Accessibility & limits",
      limitsShort: "Limits",
      dueTodaySr: (n: number) => `, ${n} due today`,
      languageLabel: "Interface language",
    },
    footer: {
      note: "Every learner shown in Marrow is a synthetic sample. No login, no tracking, no ads.",
      limits: "Accessibility & limits",
      source: "Source code",
    },
    connection: {
      online: "Connected",
      offline: "Offline mode, running on this device",
      checking: "Checking connection",
    },
    comfort: {
      trigger: "Reading comfort",
      title: "Reading comfort",
      description: "Changes apply right away and stay on this device.",
      language: "Language",
      langEn: "English",
      langEnHint: "Default interface language",
      langId: "Bahasa Indonesia",
      langIdHint: "Antarmuka berbahasa Indonesia",
      colors: "Colors",
      paper: "Warm paper",
      paperHint: "Soft off-white, less glare",
      contrast: "High contrast",
      contrastHint: "White and yellow on black",
      textSize: "Text size",
      font: "Font",
      atkinson: "Atkinson Hyperlegible",
      atkinsonHint: "Letters shaped to be hard to confuse",
      systemFont: "This device's usual font",
      listen: "Listen",
      readPage: "Read this page aloud",
      stopReading: "Stop reading",
      noTts: "Read aloud is not available in this browser.",
      connection: "Connection",
      connectionHint: "Grading, fixing gaps, and downloads keep working without internet.",
      sharedDevice: "Shared device",
      sharedDeviceHint: "Using a school or family computer? Erase what Marrow saved before you leave.",
    },
    wipe: {
      trigger: "Clear shared device",
      titleEmpty: "Erase reading settings and profiles from this browser?",
      titleSessions: (n: number) =>
        `Erase ${n} saved ${n === 1 ? "session" : "sessions"} from this browser?`,
      body: "This removes review reminders, learner profiles, and reading settings saved by Marrow. Language, colors, and text size go back to the defaults. It cannot be undone.",
      cancel: "Cancel",
      confirm: "Erase device data",
      done: "Marrow data was erased from this browser.",
    },
    home: {
      h1: "Grade understanding, not spelling or neatness.",
      lead: "Recall a lesson on paper, by keyboard, or by voice. Marrow checks the ideas you remembered and shows every word it read for meaning. Free, offline, and no login.",
      startCta: "Start a study session",
      mayaCta: "Try Maya’s sample",
      personasTitle: "Try a synthetic learner",
      personasLead:
        "Each sample opens a full study session with results you can edit and fix. The learners and their words are invented for this demo.",
      syntheticBadge: "Synthetic sample",
      lessonLabel: "Lesson",
      recallLabel: "Recall",
      openSession: (name: string) => `Open ${name}’s session`,
      stepsTitle: "Four calm steps",
      steps: [
        {
          step: 1 as const,
          title: "Read",
          body: "Pick a short lesson or paste your own notes. Listen to it if that helps.",
        },
        {
          step: 2 as const,
          title: "Recall",
          body: "Hide the notes. Type, speak, or photograph what you remember.",
        },
        {
          step: 3 as const,
          title: "Rate your confidence",
          body: "Say how sure you feel before you see a grade.",
        },
        {
          step: 4 as const,
          title: "See results and fix gaps",
          body: "Compare both grades, then practice the ideas you missed.",
        },
      ],
      constraintsTitle: "Built for real constraints",
      proofs: [
        {
          id: "offline" as const,
          title: "Works offline",
          body: "Grading, gap practice, and downloads run in your browser when the connection drops.",
        },
        {
          id: "privacy" as const,
          title: "No login, easy to wipe",
          body: "Nothing to sign up for. One button erases everything Marrow saved on a shared device.",
        },
        {
          id: "channels" as const,
          title: "Paper, keyboard, or voice",
          body: "Recall the way that suits you. A photo becomes text you can correct before grading.",
        },
        {
          id: "honest" as const,
          title: "Honest about limits",
          body: "We list what Marrow cannot do yet, with the tests behind every claim.",
        },
      ],
      limitsLink: "Read accessibility & limits",
      artCaption:
        "Switch freely between paper photos, voice dictation, and keyboard. Every channel feeds the same fair audit.",
      showcase: {
        title: "From a paper note to proof of understanding",
        lead: "Photograph a handwritten recall. Marrow reads it on your device, keeps the learner’s own words, and shows why each one counted.",
        photoAlt:
          "Synthetic photo of a ruled notebook page with three handwritten lines about cell respiration, spelled by sound",
        photoCaption: "Synthetic sample photo. Location data is removed in the browser.",
        badges: ["EXIF removed", "Read on this device"],
        readTitle: "Words Marrow read for meaning",
        proofTitle: "Offline study proof",
        proofBody: "Download the result as one HTML file under 15 KB. It opens with no connection.",
        cta: "Open Maya’s paper session",
      },
      strictVsMarrow: (rigid: number, meaning: number) => `Strict ${rigid}% · Marrow ${meaning}%`,
      sureVsScore: (sure: number, score: number) => `${sure}% sure · ${score}% score`,
      bento: {
        offline: "Keeps working in airplane mode and on a shared device.",
        review: "Reminders on day 3 and day 7 help the ideas stick.",
        calibration: "Rate your confidence first, then see how close it was.",
      },
      closing: {
        title: "Try it on your own notes.",
        body: "No account, no install. Pick a lesson or paste your own, then see both grades side by side.",
        cta: "Open the studio",
        secondary: "Try a sample session",
      },
    },
    fairness: {
      switcherLabel: "Choose a sample learner",
      title: (name: string, subject: string) => `${name}’s recall of ${subject}`,
      editLabel: (name: string) => `Edit ${name}’s words. Both grades update as you type.`,
      editBtn: "Edit this text to test live",
      doneEditing: "Done editing",
      restore: (name: string) => `Restore ${name}’s text`,
      seeRescued: (n: number) => `See the ${n} ${n === 1 ? "word" : "words"} Marrow read for meaning`,
      announced: (rigid: number, meaning: number) => `Strict grader ${rigid}%. Marrow ${meaning}%.`,
    },
    personas: {
      maya: {
        profile: "Dysgraphia and dyslexia",
        story:
          "Maya understands respiration but spells by sound, and her handwriting confuses OCR. This text is a synthetic OCR transcript of a handwritten note.",
      },
      budi: {
        profile: "English learner who switches to Indonesian",
        story:
          "Budi knows Ohm's law in Indonesian and mixes both languages when he explains it out loud. This text is a synthetic voice transcript.",
      },
      sam: {
        profile: "Keyboard-only user",
        story:
          "Sam types a clean recall with the keyboard and feels very sure, but two ideas are missing. This text is a synthetic typed answer.",
      },
    } as Record<string, { profile: string; story: string }>,
    subjects: {
      Biology: "Biology",
      Physics: "Physics",
      Civics: "Civics",
    } as Record<string, string>,
    artAlt: {
      "biology-respiration":
        "Illustration of a living cell with a mitochondrion converting glucose and oxygen into energy",
      "physics-ohms-law": "Illustration of a simple electric circuit with a battery, flowing electrons, and a resistor",
      "civics-checks-balances": "Illustration of three architectural arches balanced evenly on a beam",
      multimodal: "Illustration of a ruled note card with underlined ideas beside a microphone and keyboard keys",
      review: "Illustration of an open study notebook with two bookmarks and a small sprout growing from the center",
      offline: "Illustration of a phone in airplane mode beside an open notebook, a pencil, and a desk lamp",
      lens: "Illustration of a magnifying glass turning scribbled handwriting into two clear underlined lines and a check mark",
      calibration: "Illustration of a level balance scale and a compass beside a desk calendar with two days marked",
    } as Record<string, string>,
    scoreDuel: {
      rigidTitle: "Strict spelling grader",
      marrowTitle: "Marrow, reading for meaning",
      noPenalty: "No words marked wrong for spelling.",
      penalized: (n: number) => `${n} ${n === 1 ? "word" : "words"} marked wrong for spelling or language.`,
      repairedFrom: (meaning: number) => `Up from ${meaning}% after fixing gaps.`,
      fairer: (delta: number) => `${delta} points above the strict check, same answer.`,
      sameScore: "Same score: nothing was lost to spelling.",
    },
    rescue: {
      noneFound: "No key terms from the lesson were found yet. Edit your recall or practice the ideas below.",
      allExact: "No words needed rescuing: every matched key term was spelled exactly.",
      readAsSr: "read as",
    },
    labels: {
      reason: {
        ocr_noise_fix: "Handwriting scan fix",
        bilingual_codeswitch: "Indonesian or Spanish word",
        phonetic_match: "Spelled by sound",
        edit_distance: "Small typo",
      } as Record<RescueReason, string>,
      status: {
        mastered: "Key terms found",
        partial: "Partly explained",
        blind_spot: "Blind spot",
      } as Record<ConceptStatus, string>,
      band: {
        well_calibrated: "Well calibrated",
        overconfident: "More confident than the recall showed",
        underconfident: "Less confident than the recall showed",
      },
      calibrationAdvice: {
        overconfident: "You felt more sure than your recall showed. Start with the blind spots below.",
        underconfident: "You know more than you thought. Trust what you remember.",
        well_calibrated: "Your confidence matched your recall. Keep checking yourself this way.",
      },
      flagAdvice: {
        too_short_to_verify:
          "Your recall is too short to check. Write a few more words about what you remember.",
        copied_from_lesson:
          "Your recall matches the lesson text word for word. Close the notes and use your own words.",
        keyword_list_without_explanation:
          "You listed key words. Explain how they connect to earn full credit.",
      } as Record<AntiGamingFlag, string>,
      channel: {
        keyboard: "Typed",
        paper_photo: "Transcript of a handwritten note",
        voice: "Spoken",
        synthetic_sample: "Sample text",
      } as Record<Channel, string>,
    },
    studio: {
      h1: "Study session",
      startOver: "Start over",
      viewingSample: (name: string) => ({
        prefix: "You are viewing ",
        bold: `${name}’s synthetic sample`,
        suffix: ". Edit the recall, fix the gaps, or start over with your own lesson.",
      }),
      stepsNavAria: "Study steps",
      steps: ["Read", "Recall", "Confidence", "Results"] as readonly string[],
      stepStatus: { current: ", current step", done: ", done", pending: ", not started" },
      stepOf: (n: number, label: string) => `Step ${n} of 4 · ${label}`,
      headings: {
        1: "Read the lesson",
        2: "Recall from memory",
        3: "How confident are you that you remembered the main ideas?",
        4: "Results and fixes",
      } as Record<1 | 2 | 3 | 4, string>,
      instructions: {
        1: "Pick a lesson and read it carefully. When you are ready, hide it and start recalling.",
        2: "Choose how you want to answer, then explain everything you remember.",
        3: "Choose before you see any grade. Comparing your guess with your score shows how well you judge your own memory.",
        4: "Compare both grades, then fix any idea Marrow marked as a gap.",
      } as Record<1 | 2 | 3 | 4, string>,
      back: "Back",
      nextStep1: "Hide notes and start recall",
      nextStep2: "Next: rate your confidence",
      nextStep3: "Check my understanding",
      nextStep3Busy: "Checking your understanding…",
      checkingRecall: "Checking your recall…",
      localResult: "This result was calculated on this device.",
      offlineNotice: "Unable to reach the server. Marrow switched to offline mode so you can keep studying.",
      errLesson: "Choose a lesson, or build one from your notes.",
      errRecall: "Write a little more: at least four words that carry meaning. Or choose Load a sample recall.",
      errGrade: "Grading did not work. Select Check my understanding to try again.",
      errRepair: "Marrow could not check this answer. Select Check my answer to try again.",
      resetDialog: {
        title: "Start a new study session?",
        body: "This clears your current recall text and results from this screen. Sessions already saved to your review queue stay on this device.",
        cancel: "Cancel",
        confirm: "Start over",
      },
      read: {
        tabsAria: "Where the lesson comes from",
        samplesTab: "Sample lessons",
        notesTab: "Your own notes",
        chooseLesson: "Choose a lesson",
        fromYourNotes: "from your notes",
        syntheticLesson: "synthetic sample lesson",
        keyIdeas: "Key ideas to remember",
        readAloud: "Read lesson aloud",
        bilingualNote: null as string | null,
        timerLabel: "Use 2-minute focus timer",
        timerUpSr: "Two minutes are up.",
        timerUpVisible: " Two minutes are up. Hide the notes when you are ready.",
        titleLabel: "Lesson title",
        titlePlaceholder: "e.g. Photosynthesis",
        notesLabel: "Your notes",
        notesHint:
          "Paste plain sentences. Marrow picks up to 5 key ideas to check. When connected, your notes go to Marrow’s own server to build the questions and are not saved there.",
        notesPlaceholder: "Paste a few paragraphs from your class notes…",
        chooseFile: "Or choose a PDF or text file",
        chosenFile: (name: string) => `Chosen: ${name}`,
        removeFile: "Remove file",
        fileHint: "Up to 4 MB. Scanned PDFs without text cannot be read.",
        buildBtn: "Build my lesson",
        buildingBtn: "Building your lesson…",
        errTitle: "Give the lesson a short title, for example “Photosynthesis”.",
        errEmptyNotes: "Paste your notes, or choose a PDF or text file.",
        errBothNotesAndFile: "Paste your notes or choose one file, not both. Clear one to continue.",
        errBuild: "Marrow could not build a lesson from these notes. Add a few full sentences about the topic, or choose a sample lesson.",
        errPdfOffline: "Reading a PDF needs a connection. Paste the text instead, or choose a sample lesson.",
      },
      recall: {
        hiddenPrefix: "Notes are hidden. Share what you remember about ",
        hiddenSuffix: ". Marrow recognizes many spelling and scanning errors. Check the transcript before grading.",
        tabsAria: "How you will recall",
        tabKeyboard: "Keyboard",
        tabPhoto: "Paper photo",
        tabVoice: "Voice",
        showSpelling: "Show red spellcheck lines",
        loadSample: (name: string) => `Load a sample recall (${name}, synthetic)`,
        textareaLabel: "Your recall",
        textareaHint:
          "Explain the ideas in your own words. English, plus Indonesian or Spanish terms in sample lessons, are recognized.",
        textareaPlaceholder: "Write what you remember here…",
        counter: (words: number, chars: string, max: string) =>
          `${words} ${words === 1 ? "word" : "words"} · ${chars} of ${max} characters`,
        dataNote:
          "When connected, Marrow sends this text to its own server to grade it and does not save it there. Offline, it is graded in this browser.",
      },
      photo: {
        intro:
          "Write what you remember on paper, then upload a photo or take one with your camera. Marrow re-saves the image inside this browser first, removing location and camera details.",
        upload: "Upload a photo",
        uploadAnother: "Upload a different photo",
        take: "Take a photo",
        trySample: "Try Maya’s sample photo",
        loadingSample: "Loading sample…",
        dropHint: "PNG, JPEG, or WebP. You can also drag and drop or paste an image here.",
        previewAlt: "The photo you chose",
        removePhoto: "Remove photo",
        readOnline: "Read handwriting online",
        readOnlineHint: "Best with messy handwriting. Asks for permission before sending the photo.",
        readDevice: "Read it on this device",
        readDeviceHintBoth: "Private and works offline. Less accurate with messy handwriting.",
        readDeviceHintOnly:
          "Runs privately in this browser and works offline. Always review the text below before continuing.",
        reading: "Reading your photo…",
        readingDeviceMsg: "Reading your photo on this device…",
        readingOnlineMsg: "Reading your photo online…",
        fallbackMsg: "The online reader was not available, so Marrow is reading the photo on this device…",
        progressAria: "Photo reading progress",
        confidenceLevels: { High: "High", Medium: "Medium", Low: "Low" },
        doneMsg: (level: string, pct: number) =>
          `Reading confidence: ${level} (${pct}%). The words are in the recall box below. Fix any word that was read wrong before you continue.`,
        errBadType: "Use a PNG, JPEG, or WebP photo.",
        errSample: "Could not load the sample photo. Upload your own photo or type instead.",
        errUnreadable:
          "Marrow could not read words in this photo. Try a brighter, flatter photo, or type your recall instead.",
        cameraTitle: "Take a photo of your notes",
        errReaderOffline:
          "The photo reader has not been downloaded to this device yet. Connect to the internet once, or type your recall instead.",
        cameraDesc:
          "Hold the page flat in bright light. The photo stays on this device unless you choose online reading later.",
        cameraPreviewAria: "Live camera preview",
        cameraStarting: "Starting camera…",
        cameraSwitch: "Switch camera",
        cameraCancel: "Cancel",
        cameraCapture: "Capture photo",
        cameraUnsupported:
          "This browser cannot open the camera directly. Close this dialog and use Upload a photo instead.",
        cameraBlocked:
          "Camera access was blocked. Allow camera permission in your browser settings, or use Upload a photo instead.",
        cameraNotFound: "No camera was found on this device. Close this dialog and use Upload a photo instead.",
        cameraOtherErr: "Could not start the camera right now. Close this dialog and use Upload a photo instead.",
        cameraCaptureErr: "Could not capture the frame. Try again, or upload a photo instead.",
        consentTitle: "Send this photo to be read online?",
        consentP1:
          "The photo goes to the Marrow server and on to Google’s Gemini service, which turns handwriting into text. Marrow does not keep the photo.",
        consentP2:
          "Google’s free service may use what it receives to improve its products. Use a photo that does not show your name, face, or school.",
        consentCancel: "Cancel",
        consentSend: "Send photo",
      },
      voice: {
        unsupported: "Voice dictation is not supported in this browser. Switch to Keyboard or Paper photo.",
        switchKeyboard: "Switch to Keyboard",
        intro:
          "Explain the lesson out loud. Each finished phrase is added to the recall box below, where you can fix it. Your browser’s speech service does the listening, and some browsers, like Chrome, send the audio to their own servers.",
        langLabel: "Language you will speak",
        start: "Start speaking",
        stop: "Stop speaking",
        listening: "Listening…",
        errors: {
          "not-allowed":
            "Microphone access was blocked. Allow it in the browser's site settings, or type instead.",
          "no-speech": "No speech was heard. Check the microphone and try again.",
          network: "The browser's speech service needs a connection. Type or use a photo while offline.",
          other: "Dictation stopped unexpectedly. Try again, or type instead.",
        },
      },
      confidence: {
        label: "My confidence",
        valueText: (n: number) => `${n} percent`,
        quickPrompt: "Or choose a value",
      },
      results: {
        masteryTitle: "Key terms found for every idea (100%)",
        masteryBody: (before: number) =>
          `Your score went from ${before}% to 100%. Try recalling these ideas again on days 3 and 7.`,
        twoGrades: "Two grades for the same answer",
        readFeedback: "Read feedback aloud",
        feedbackLanguageNote: "",
        feedback: feedbackEn,
        masteryAnnounced: (score: number) => `The score is now ${score}%.`,
        summaryLine: (strict: number, marrow: number) => `Strict check ${strict}% · Marrow ${marrow}%`,
        practiceNow: (n: number) => `Practice ${n} open ${n === 1 ? "idea" : "ideas"}`,
        showHint: "Show a hint from the lesson",
        calibrationLine: (jol: number, score: number, band: string) =>
          `You felt ${jol}% sure. Your first recall scored ${score}%. ${band}.`,
        whatRead: "What Marrow read",
        underlinedLine: (n: number, wrong: number) =>
          `Underlined: ${n} distinct ${n === 1 ? "spelling or word" : "spellings or words"} Marrow recognized. The strict check misses ${wrong} of them.`,
        editRecall: "Edit recall and check again",
        ideaByIdea: "Idea by idea",
        needsOwnWords: "Needs your own words",
        fixedJustNow: "· matched in practice",
        inYourWords: "From your first recall",
        copiedCardNote:
          "This recall matched the lesson text word for word. Edit your recall in your own words to verify understanding.",
        repairPlaceholder: "Write a short sentence in your own words…",
        repairShortErr: "Answer in a short sentence of your own.",
        checkAnswer: "Check my answer",
        checkingAnswer: "Checking…",
        keepProgress: "Keep your progress",
        proofNameLabel: "Name on the proof (optional)",
        proofNamePlaceholder: "e.g. Maya",
        downloadProof: "Download offline proof",
        proofHint: "One small web page with both grades and every rescued word. It opens without internet. The page is in English.",
        copiedScheduleNote:
          "Rewrite the recall in your own words first to schedule spaced review reminders.",
        practiceAgain: (ideas: number, dates: string) =>
          `Practice ${ideas} ${ideas === 1 ? "idea" : "ideas"} again on ${dates}.`,
        addCalendar: "Add review reminders to my calendar",
        calendarHint: "Spacing practice 3 and 7 days apart helps memories last.",
        nothingToSchedule: "Nothing to schedule: key terms were found for every idea.",
        savedFor: "Saved on this device for ",
        openQueue: "Open your review queue",
        removeSession: "Remove this session",
        notSaved: "This session is not saved on this device.",
        removeDialogTitle: "Remove this saved session from this browser?",
        removeDialogBody:
          "This deletes its saved score and spaced review reminders from this device. Your results stay visible on this screen until you leave.",
        removeCancel: "Cancel",
        removeConfirm: "Remove session",
        downloadedProof: (name: string) => `Downloaded ${name}.`,
        downloadedIcs: (name: string) => `Downloaded ${name}. Open it to add the reminders to your calendar.`,
        downloadFailed: "The download did not work. Check that this browser allows downloads, then try again.",
        andJoin: " and ",
      },
    },
    review: {
      h1: "Review queue",
      lead: "Ideas you missed come back 3 and 7 days after a session. Practicing them from memory at spaced times helps them stick.",
      emptyBody: "No review reminders yet. Finish a study session in Studio to schedule day 3 and day 7 practice.",
      openStudio: "Open Studio",
      dueToday: (n: number) => `Due today (${n})`,
      dueEmpty: "Nothing is due today.",
      comingUp: (n: number) => `Coming up (${n})`,
      comingEmpty: "Nothing else is scheduled.",
      practiced: (n: number) => `Practiced (${n})`,
      guestProfile: "Guest learner",
      profileHeading: (name: string) => `Learner on this device: ${name}`,
      profileDesc:
        "Sharing a device? Each learner can keep a separate queue under a nickname. No password, so do not use it for anything private.",
      switchTo: (name: string) => `Switch to ${name}`,
      compare: "Compare with the lesson",
      switchLabel: "Switch learner profile",
      nicknamePlaceholder: "e.g. Alex",
      useProfile: "Use this profile",
      dayReview: (days: number) => `Day ${days} review`,
      dueTodayBadge: "due today",
      fromSession: (title: string) => `From ${title}`,
      sampleTitle: (title: string, name: string) => `${title} (sample: ${name})`,
      markPracticed: "I practiced this from memory",
      markUnpracticed: "Mark as not practiced",
      practiceInStudio: "Practice lesson in Studio",
      practiceNotesInStudio: "Paste your notes in Studio again",
      savedSessions: (n: number) => `Saved sessions (${n})`,
      sessionSummary: (date: string, rigid: number, meaning: number, updated: number | null, reminders: number) =>
        `${date} · strict ${rigid}% · Marrow ${meaning}%${updated != null && updated !== meaning ? ` · after fixes ${updated}%` : ""} · ${reminders} ${reminders === 1 ? "reminder" : "reminders"}`,
      remove: "Remove",
      removeTitle: (title: string) => `Remove “${title}”?`,
      removeBody: (reminders: number) =>
        `This deletes the saved score and ${reminders} ${reminders === 1 ? "review reminder" : "review reminders"} for this session from this browser. It cannot be undone.`,
      removeCancel: "Cancel",
      removeConfirm: "Remove session",
      sharedTitle: "Shared device",
      sharedBody:
        "The sessions listed here are saved only in this browser: lesson titles, scores and review questions. Erase them before you hand the device to someone else.",
    },
    limits: {
      h1: "Accessibility & limits",
      lead: "AccessED Hacks asks every project five questions. Here are Marrow’s answers, the checks behind them, and what Marrow cannot do yet.",
      questions: [
        {
          q: "Can someone finish the main task with only a keyboard?",
          a: "Yes. Every control is a real button, link, or form field, or a radio group and tab list that follows the arrow-key pattern. A skip link comes first, focus rings are 3 pixels thick, and each new step moves focus to its heading.",
          evidence: [
            "An automated browser test opens Maya’s sample, fixes her blind spot, and downloads the proof using only the keyboard.",
            "Main buttons, tabs, and text fields are at least 44 pixels tall, and the automated axe checks include the WCAG 2.2 target size rule. Nothing depends on drag, hover, or a time limit.",
          ],
        },
        {
          q: "Is it usable without relying on color or sound alone?",
          a: "Yes. Every status pairs an icon and a word with its color: Key terms found, Partly explained, Blind spot. Read-aloud is optional, and everything it says is also on the screen.",
          evidence: [
            "Automated axe checks found no contrast failure where they could measure. Text on tinted panels still needs a manual check.",
            "A high-contrast mode (white and yellow on black) and three text sizes sit in Reading comfort.",
          ],
        },
        {
          q: "Are labels, instructions, and feedback clear?",
          a: "Each step does one job, says where you are (Step 2 of 4), and gives one plain instruction. Errors appear next to the field or button they are about and say what to try next.",
          evidence: [
            "Feedback quotes the learner’s own sentence as proof. Marrow does not write an answer for them.",
            "Every rescued word shows the rule that allowed it, such as Spelled by sound or Indonesian or Spanish word.",
          ],
        },
        {
          q: "Does it work with slow internet, small screens, or shared devices?",
          a: "Yes. The grading rules run in the browser too, so a session can go on when the connection drops. While connected, notes and answers go to Marrow’s own server for grading; it has no database. There is no login, and one button erases everything Marrow saved on the device.",
          evidence: [
            "The browser engine reproduces the server’s results on all benchmark cases, checked by an automated parity test.",
            "Pages are checked at 320 and 375 pixels wide for sideways scrolling. The app keeps working from its offline cache after the first visit.",
          ],
        },
      ],
      q5Title: "What shows that learners actually learn?",
      q5Body: (cases: number) =>
        `Marrow is built on two of the best-supported study habits, practice testing and spaced practice (Dunlosky and colleagues, 2013). Fairness is measured, not assumed: a benchmark of ${cases} synthetic recalls compares a strict spelling grader with Marrow, using the same answer key.`,
      benchSummary: (passed: number, cases: number, falsePasses: number) =>
        `${passed} of ${cases} synthetic cases met their expected results. Anti-gaming cases that went over their score cap: ${falsePasses}.`,
      benchRegionAria: "Benchmark scores by recall group",
      benchCaptionSr: (cases: number) =>
        `Benchmark comparison of strict spelling grader versus Marrow across ${cases} synthetic recalls`,
      colGroup: "Group of recalls",
      colCases: "Cases",
      colStrict: "Strict grader",
      colStrictShort: "Strict",
      colMarrow: "Marrow",
      q5Evidence: [
        "Scores are averages per group of synthetic recalls written by the team, not results from learners.",
        "A practice answer that says what the question asks for raises the score: Maya’s sample goes from 85% to 100%. An answer that only names a term, says “I do not know”, or goes against the lesson stays open.",
        "The confidence check shows over- and under-confidence, such as Sam feeling 90% sure of a 64% recall.",
      ],
      knownLimitsTitle: "Known limits",
      knownLimits: [
        "Reading handwriting online uses Google’s free Gemini service, which may use photos to improve its products. Marrow only offers online reading when configured on the server, asks before sending a photo, and defaults to on-device reading.",
        "On-device photo reading struggles with joined-up or messy handwriting. Always check the transcript before grading.",
        "Voice dictation depends on the browser: some browsers do not offer it, and some, like Chrome, send the audio to their own servers. Each recording listens for one language at a time.",
        "Marrow checks key terms and some relationships. Four sample questions also check how you connect words, such as which substance breaks down and what it becomes. An unusual explanation may go unrecognized, and an incorrect one may still match. Questions built from your notes use key terms only. Compare the result with your lesson.",
        "Indonesian and Spanish support is a fixed list of 164 study words, chosen for the sample lessons.",
        "Automated checks find only part of all accessibility problems, and Marrow has not yet been tested with screen reader users.",
        "Every learner, recall, and photo in this demo is synthetic. Results signed by the server expire after 24 hours; after that, fixes continue on the device.",
      ],
      tryStudio: "Try it in the Studio",
      suiteLabels: {} as Record<string, string>,
    },
    notFound: {
      title: "Page not found · Marrow",
      h1: "This page does not exist",
      body: "The link may be old or mistyped. Your saved reviews are still safely stored on this device.",
      cta: "Go to the home page",
    },
    photoTabShort: "Photo",
    fileChecks: {
      photoTooBig: "This photo is larger than 20 MB. Choose a smaller photo or type instead.",
      notesTooBig: "This file is larger than 4 MB. Choose a smaller file, or paste your notes instead.",
      notesWrongType: "Choose a PDF or text file, or paste your notes instead.",
    },
  },
  id: {
    localeTag: "id-ID",
    close: "Tutup",
    ttsLang: "id-ID",
    skipToMain: "Lompat ke konten utama",
    pageTitles: {
      "/": "Marrow | Latihan mengingat dengan bantuan ejaan",
      "/studio": "Sesi belajar · Marrow",
      "/review": "Antrean ulasan · Marrow",
      "/limits": "Aksesibilitas & batas · Marrow",
    },
    nav: {
      ariaLabel: "Navigasi utama",
      studio: "Studio",
      review: "Ulasan",
      limits: "Aksesibilitas & batas",
      limitsShort: "Batas",
      dueTodaySr: (n: number) => `, ${n} jatuh tempo hari ini`,
      languageLabel: "Bahasa antarmuka",
    },
    footer: {
      note: "Semua pelajar di Marrow adalah sampel sintetis. Tanpa login, tanpa pelacakan, tanpa iklan.",
      limits: "Aksesibilitas & batas",
      source: "Kode sumber",
    },
    connection: {
      online: "Terhubung",
      offline: "Mode offline, berjalan di perangkat ini",
      checking: "Memeriksa koneksi",
    },
    comfort: {
      trigger: "Kenyamanan baca",
      title: "Kenyamanan baca",
      description: "Perubahan langsung diterapkan dan tersimpan hanya di perangkat ini.",
      language: "Bahasa",
      langEn: "English",
      langEnHint: "Antarmuka berbahasa Inggris",
      langId: "Bahasa Indonesia",
      langIdHint: "Antarmuka berbahasa Indonesia",
      colors: "Warna",
      paper: "Kertas hangat",
      paperHint: "Putih gading lembut, rendah silau",
      contrast: "Kontras tinggi",
      contrastHint: "Putih dan kuning di atas hitam",
      textSize: "Ukuran teks",
      font: "Jenis huruf",
      atkinson: "Atkinson Hyperlegible",
      atkinsonHint: "Bentuk huruf dirancang agar tidak mudah tertukar",
      systemFont: "Huruf bawaan perangkat ini",
      listen: "Dengarkan",
      readPage: "Bacakan halaman ini",
      stopReading: "Berhenti membacakan",
      noTts: "Fitur baca suara tidak tersedia di browser ini.",
      connection: "Koneksi",
      connectionHint: "Penilaian, perbaikan konsep, dan unduhan tetap jalan tanpa internet.",
      sharedDevice: "Perangkat bersama",
      sharedDeviceHint: "Memakai komputer sekolah atau keluarga? Hapus data Marrow sebelum selesai.",
    },
    wipe: {
      trigger: "Bersihkan perangkat bersama",
      titleEmpty: "Hapus pengaturan baca dan profil dari browser ini?",
      titleSessions: (n: number) => `Hapus ${n} sesi tersimpan dari browser ini?`,
      body: "Ini akan menghapus pengingat ulasan, profil pelajar, dan pengaturan baca yang disimpan Marrow. Bahasa, warna, dan ukuran teks kembali ke bawaan. Tindakan ini tidak bisa dibatalkan.",
      cancel: "Batal",
      confirm: "Hapus data perangkat",
      done: "Data Marrow telah dihapus dari browser ini.",
    },
    home: {
      h1: "Nilai pemahaman, bukan ejaan atau kerapian.",
      lead: "Ingat kembali pelajaran lewat kertas, ketikan, atau suara. Marrow memeriksa gagasan yang kamu pahami dan menunjukkan setiap kata yang dibaca maknanya. Gratis, bisa offline, tanpa login.",
      startCta: "Mulai sesi belajar",
      mayaCta: "Coba sampel Maya",
      personasTitle: "Coba pelajar sintetis",
      personasLead:
        "Setiap sampel membuka sesi belajar lengkap dengan hasil yang bisa kamu ubah dan perbaiki. Seluruh pelajar dan teksnya dibuat khusus untuk demo ini.",
      syntheticBadge: "Sampel sintetis",
      lessonLabel: "Pelajaran",
      recallLabel: "Cara ingat",
      openSession: (name: string) => `Buka sesi ${name}`,
      stepsTitle: "Empat langkah tenang",
      steps: [
        {
          step: 1 as const,
          title: "Baca",
          body: "Pilih pelajaran singkat atau tempel catatan sendiri. Dengarkan bila itu membantu.",
        },
        {
          step: 2 as const,
          title: "Ingat kembali",
          body: "Sembunyikan catatan. Ketik, ucapkan, atau foto apa yang kamu ingat.",
        },
        {
          step: 3 as const,
          title: "Ukur keyakinan",
          body: "Tentukan seberapa yakin kamu sebelum melihat nilai.",
        },
        {
          step: 4 as const,
          title: "Lihat hasil & perbaiki",
          body: "Bandingkan kedua nilai, lalu latih gagasan yang masih terlewat.",
        },
      ],
      constraintsTitle: "Dirancang untuk kondisi nyata",
      proofs: [
        {
          id: "offline" as const,
          title: "Tetap jalan offline",
          body: "Penilaian, perbaikan konsep, dan unduhan berjalan langsung di browser saat sinyal putus.",
        },
        {
          id: "privacy" as const,
          title: "Tanpa login, mudah dihapus",
          body: "Tidak perlu membuat akun. Satu tombol menghapus semua data Marrow di perangkat bersama.",
        },
        {
          id: "channels" as const,
          title: "Kertas, ketikan, atau suara",
          body: "Ingat dengan cara paling nyaman. Foto diubah jadi teks yang bisa kamu perbaiki sebelum dinilai.",
        },
        {
          id: "honest" as const,
          title: "Jujur soal batasan",
          body: "Kami cantumkan apa yang belum bisa dilakukan Marrow beserta bukti pengujiannya.",
        },
      ],
      limitsLink: "Baca aksesibilitas & batasan",
      artCaption:
        "Berpindah bebas antara foto kertas, dikte suara, dan keyboard. Semua jalur masuk ke penilaian adil yang sama.",
      showcase: {
        title: "Dari catatan kertas ke bukti pemahaman",
        lead: "Foto catatan tulisan tangan. Marrow membacanya di perangkatmu, mempertahankan kata-kata asli pelajar, dan menunjukkan alasan tiap kata dihitung.",
        photoAlt:
          "Foto sintetis halaman buku bergaris dengan tiga baris tulisan tangan tentang respirasi sel, dieja sesuai bunyi",
        photoCaption: "Foto sampel sintetis. Data lokasi dihapus di browser.",
        badges: ["EXIF dihapus", "Dibaca di perangkat ini"],
        readTitle: "Kata yang dibaca maknanya oleh Marrow",
        proofTitle: "Bukti belajar offline",
        proofBody: "Unduh hasilnya sebagai satu file HTML di bawah 15 KB. Bisa dibuka tanpa koneksi.",
        cta: "Buka sesi kertas Maya",
      },
      strictVsMarrow: (rigid: number, meaning: number) => `Ketat ${rigid}% · Marrow ${meaning}%`,
      sureVsScore: (sure: number, score: number) => `${sure}% yakin · skor ${score}%`,
      bento: {
        offline: "Tetap jalan dalam mode pesawat dan di perangkat bersama.",
        review: "Pengingat hari ke-3 dan ke-7 membantu gagasan melekat.",
        calibration: "Ukur keyakinanmu dulu, lalu lihat seberapa tepat.",
      },
      closing: {
        title: "Coba dengan catatanmu sendiri.",
        body: "Tanpa akun, tanpa instalasi. Pilih pelajaran atau tempel catatanmu, lalu lihat kedua nilai berdampingan.",
        cta: "Buka studio",
        secondary: "Coba sesi sampel",
      },
    },
    fairness: {
      switcherLabel: "Pilih pelajar sampel",
      title: (name: string, subject: string) => `Ingatan ${name} tentang ${subject}`,
      editLabel: (name: string) => `Ubah tulisan ${name}. Kedua nilai langsung berubah saat kamu mengetik.`,
      editBtn: "Edit teks ini untuk uji langsung",
      doneEditing: "Selesai mengedit",
      restore: (name: string) => `Kembalikan teks ${name}`,
      seeRescued: (n: number) => `Lihat ${n} kata yang dibaca maknanya oleh Marrow`,
      announced: (rigid: number, meaning: number) => `Penilai ketat ${rigid}%. Marrow ${meaning}%.`,
    },
    personas: {
      maya: {
        profile: "Disgrafia dan disleksia",
        story:
          "Maya paham respirasi sel tetapi mengeja sesuai bunyi, dan tulisan tangannya menyulitkan OCR. Teks ini adalah transkrip OCR sintetis dari catatan kertas.",
      },
      budi: {
        profile: "Pelajar bilingual yang mencampur bahasa Indonesia",
        story:
          "Budi paham hukum Ohm dalam bahasa Indonesia dan mencampur dua bahasa saat menjelaskan lisan. Teks ini adalah transkrip suara sintetis.",
      },
      sam: {
        profile: "Pengguna khusus keyboard",
        story:
          "Sam mengetik jawaban rapi dengan keyboard dan sangat yakin, tetapi dua gagasan inti masih terlewat. Teks ini adalah jawaban ketikan sintetis.",
      },
    } as Record<string, { profile: string; story: string }>,
    subjects: {
      Biology: "Biologi",
      Physics: "Fisika",
      Civics: "Kewarganegaraan",
    } as Record<string, string>,
    artAlt: {
      "biology-respiration": "Ilustrasi sel hidup dengan mitokondria yang mengubah glukosa dan oksigen menjadi energi",
      "physics-ohms-law": "Ilustrasi rangkaian listrik sederhana dengan baterai, aliran elektron, dan resistor",
      "civics-checks-balances": "Ilustrasi tiga lengkungan bangunan yang seimbang di atas sebuah balok",
      multimodal: "Ilustrasi kartu catatan bergaris dengan gagasan bergaris bawah di samping mikrofon dan tombol keyboard",
      review: "Ilustrasi buku catatan terbuka dengan dua pembatas buku dan tunas kecil yang tumbuh di tengahnya",
      offline: "Ilustrasi ponsel dalam mode pesawat di samping buku catatan terbuka, pensil, dan lampu meja",
      lens: "Ilustrasi kaca pembesar yang mengubah coretan tulisan tangan menjadi dua baris rapi bergaris bawah dan tanda centang",
      calibration: "Ilustrasi timbangan seimbang dan kompas di samping kalender meja dengan dua hari yang ditandai",
    } as Record<string, string>,
    scoreDuel: {
      rigidTitle: "Penilai ejaan ketat",
      marrowTitle: "Marrow, menilai makna",
      noPenalty: "Tidak ada kata yang disalahkan karena ejaan.",
      penalized: (n: number) => `${n} kata disalahkan karena ejaan atau campuran bahasa.`,
      repairedFrom: (meaning: number) => `Naik dari ${meaning}% setelah memperbaiki celah konsep.`,
      fairer: (delta: number) => `${delta} poin di atas pemeriksa ketat untuk jawaban yang sama.`,
      sameScore: "Skor sama: tidak ada poin yang hilang akibat ejaan.",
    },
    rescue: {
      noneFound: "Belum ada istilah kunci pelajaran yang ditemukan. Edit ingatanmu atau latih gagasan di bawah.",
      allExact: "Tidak ada kata yang perlu diselamatkan: setiap istilah kunci yang cocok sudah dieja persis.",
      readAsSr: "dibaca sebagai",
    },
    labels: {
      reason: {
        ocr_noise_fix: "Perbaikan pindai tulisan tangan",
        bilingual_codeswitch: "Kata bahasa Indonesia atau Spanyol",
        phonetic_match: "Dieja sesuai bunyi",
        edit_distance: "Salah ketik ringan",
      } as Record<RescueReason, string>,
      status: {
        mastered: "Istilah kunci ditemukan",
        partial: "Dijelaskan sebagian",
        blind_spot: "Titik buta",
      } as Record<ConceptStatus, string>,
      band: {
        well_calibrated: "Kalibrasi tepat",
        overconfident: "Lebih yakin daripada isi ingatan",
        underconfident: "Kurang yakin dibanding hasil ingatan",
      },
      calibrationAdvice: {
        overconfident: "Kamu merasa lebih yakin daripada isi ingatanmu. Mulailah dari titik buta di bawah.",
        underconfident: "Kamu ternyata tahu lebih banyak daripada perkiraanmu. Percayai apa yang kamu ingat.",
        well_calibrated: "Keyakinanmu selaras dengan hasil ingatanmu. Pertahankan cara memeriksa diri seperti ini.",
      },
      flagAdvice: {
        too_short_to_verify:
          "Ingatanmu terlalu singkat untuk diperiksa. Tulis beberapa kata lagi tentang hal yang kamu ingat.",
        copied_from_lesson:
          "Jawabanmu sama persis dengan teks pelajaran. Tutup catatan dan jelaskan dengan kalimatmu sendiri.",
        keyword_list_without_explanation:
          "Kamu baru menuliskan daftar kata kunci. Jelaskan hubungannya agar mendapat nilai penuh.",
      } as Record<AntiGamingFlag, string>,
      channel: {
        keyboard: "Ketikan",
        paper_photo: "Transkrip catatan tulisan tangan",
        voice: "Suara",
        synthetic_sample: "Teks sampel",
      } as Record<Channel, string>,
    },
    studio: {
      h1: "Sesi belajar",
      startOver: "Mulai ulang",
      viewingSample: (name: string) => ({
        prefix: "Kamu sedang melihat ",
        bold: `sampel sintetis ${name}`,
        suffix: ". Edit jawabannya, perbaiki celah konsep, atau mulai ulang dengan pelajaranmu sendiri.",
      }),
      stepsNavAria: "Langkah belajar",
      steps: ["Baca", "Ingat", "Keyakinan", "Hasil"] as readonly string[],
      stepStatus: { current: ", langkah saat ini", done: ", selesai", pending: ", belum dimulai" },
      stepOf: (n: number, label: string) => `Langkah ${n} dari 4 · ${label}`,
      headings: {
        1: "Baca pelajarannya",
        2: "Ingat kembali tanpa catatan",
        3: "Seberapa yakin kamu sudah mengingat gagasan utamanya?",
        4: "Hasil dan perbaikan",
      } as Record<1 | 2 | 3 | 4, string>,
      instructions: {
        1: "Pilih satu pelajaran dan baca dengan tenang. Jika sudah siap, sembunyikan catatan lalu mulai mengingat.",
        2: "Pilih cara menjawab yang paling nyaman, lalu jelaskan semua yang kamu ingat.",
        3: "Pilih sebelum melihat nilai. Membandingkan tebakan dengan skor melatih ketepatan menilai ingatan sendiri.",
        4: "Bandingkan kedua nilai, lalu perbaiki gagasan yang masih ditandai sebagai titik buta.",
      } as Record<1 | 2 | 3 | 4, string>,
      back: "Kembali",
      nextStep1: "Sembunyikan catatan & mulai ingat",
      nextStep2: "Lanjut: ukur keyakinan",
      nextStep3: "Periksa pemahamanku",
      nextStep3Busy: "Memeriksa pemahamanmu…",
      checkingRecall: "Memeriksa ingatanmu…",
      localResult: "Hasil ini dihitung di perangkat ini.",
      offlineNotice: "Server tidak terjangkau. Marrow beralih ke mode offline agar kamu tetap bisa belajar.",
      errLesson: "Pilih satu pelajaran, atau buat pelajaran dari catatanmu sendiri.",
      errRecall: "Tulis sedikit lagi: minimal empat kata yang bermakna. Atau pilih Muat contoh ingatan.",
      errGrade: "Penilaian gagal dijalankan. Pilih Periksa pemahamanku untuk mencoba lagi.",
      errRepair: "Marrow belum bisa memeriksa jawaban ini. Pilih Periksa jawabanku untuk mencoba lagi.",
      resetDialog: {
        title: "Mulai sesi belajar baru?",
        body: "Teks ingatan dan hasil di layar ini akan dibersihkan. Sesi yang sudah tersimpan di antrean ulasan tetap aman di perangkat ini.",
        cancel: "Batal",
        confirm: "Mulai ulang",
      },
      read: {
        tabsAria: "Sumber pelajaran",
        samplesTab: "Pelajaran contoh",
        notesTab: "Catatan sendiri",
        chooseLesson: "Pilih pelajaran",
        fromYourNotes: "dari catatanmu",
        syntheticLesson: "pelajaran contoh sintetis",
        keyIdeas: "Gagasan utama yang perlu diingat",
        readAloud: "Bacakan pelajaran",
        bilingualNote:
          "Teks contoh ini berbahasa Inggris; saat mengingat nanti kamu bebas menjawab dalam bahasa Inggris atau mencampur istilah bahasa Indonesia.",
        timerLabel: "Gunakan pengatur waktu fokus 2 menit",
        timerUpSr: "Waktu dua menit selesai.",
        timerUpVisible: " Waktu dua menit selesai. Sembunyikan catatan saat kamu siap.",
        titleLabel: "Judul pelajaran",
        titlePlaceholder: "mis. Fotosintesis",
        notesLabel: "Catatanmu",
        notesHint:
          "Tempel kalimat sederhana. Marrow mengambil hingga 5 gagasan utama untuk diuji. Saat terhubung, catatanmu dikirim ke server Marrow sendiri untuk membuat pertanyaan dan tidak disimpan di sana.",
        notesPlaceholder: "Tempel beberapa paragraf catatan kelasmu di sini…",
        chooseFile: "Atau pilih file PDF / teks",
        chosenFile: (name: string) => `Terpilih: ${name}`,
        removeFile: "Hapus file",
        fileHint: "Maksimal 4 MB. PDF hasil pindai gambar tanpa teks belum bisa dibaca.",
        buildBtn: "Buat pelajaranku",
        buildingBtn: "Menyusun pelajaranmu…",
        errTitle: "Beri judul singkat untuk pelajaran ini, misalnya “Fotosintesis”.",
        errEmptyNotes: "Tempel catatanmu, atau pilih file PDF atau teks.",
        errBothNotesAndFile: "Pilih salah satu: tempel catatan atau unggah file, jangan keduanya. Hapus salah satu dulu.",
        errBuild:
          "Marrow belum bisa menyusun pelajaran dari catatan ini. Tambahkan beberapa kalimat lengkap tentang topiknya, atau pilih pelajaran contoh.",
        errPdfOffline: "Membaca PDF memerlukan koneksi internet. Tempel teksnya saja, atau pilih pelajaran contoh.",
      },
      recall: {
        hiddenPrefix: "Catatan disembunyikan. Ceritakan apa yang kamu ingat tentang ",
        hiddenSuffix: ". Marrow mengenali banyak salah eja dan salah baca pindaian. Periksa teksnya sebelum dinilai.",
        tabsAria: "Cara kamu mengingat",
        tabKeyboard: "Ketik",
        tabPhoto: "Foto kertas",
        tabVoice: "Suara",
        showSpelling: "Tampilkan garis merah ejaan",
        loadSample: (name: string) => `Muat contoh ingatan (${name}, sintetis)`,
        textareaLabel: "Ingatanmu",
        textareaHint:
          "Jelaskan gagasan dengan bahasamu sendiri. Bahasa Inggris, serta istilah bahasa Indonesia atau Spanyol pada pelajaran contoh, dikenali otomatis.",
        textareaPlaceholder: "Tulis apa yang kamu ingat di sini…",
        counter: (words: number, chars: string, max: string) => `${words} kata · ${chars} dari ${max} karakter`,
        dataNote:
          "Saat terhubung, Marrow mengirim teks ini ke servernya sendiri untuk dinilai dan tidak menyimpannya di sana. Saat offline, teks dinilai di browser ini.",
      },
      photo: {
        intro:
          "Tulis ingatanmu di kertas, lalu unggah foto atau ambil langsung lewat kamera. Marrow menyimpan ulang gambar di browser terlebih dahulu agar data lokasi dan kamera terhapus.",
        upload: "Unggah foto",
        uploadAnother: "Unggah foto lain",
        take: "Ambil foto",
        trySample: "Coba foto sampel Maya",
        loadingSample: "Memuat sampel…",
        dropHint: "PNG, JPEG, atau WebP. Kamu juga bisa tarik-lepas atau tempel (paste) gambar di sini.",
        previewAlt: "Foto yang kamu pilih",
        removePhoto: "Hapus foto",
        readOnline: "Baca tulisan tangan online",
        readOnlineHint: "Terbaik untuk tulisan tangan sambung. Meminta izin terlebih dahulu sebelum mengirim foto.",
        readDevice: "Baca di perangkat ini",
        readDeviceHintBoth: "Privat dan jalan offline. Kurang akurat untuk tulisan yang sangat berantakan.",
        readDeviceHintOnly:
          "Berjalan privat di browser ini dan bisa offline. Selalu periksa hasil teks di bawah sebelum lanjut.",
        reading: "Membaca fotomu…",
        readingDeviceMsg: "Membaca fotomu di perangkat ini…",
        readingOnlineMsg: "Membaca fotomu secara online…",
        fallbackMsg: "Pembaca online tidak tersedia, jadi Marrow membaca foto langsung di perangkat ini…",
        progressAria: "Progres pembacaan foto",
        confidenceLevels: { High: "Tinggi", Medium: "Sedang", Low: "Rendah" },
        doneMsg: (level: string, pct: number) =>
          `Keyakinan baca: ${level} (${pct}%). Teks sudah masuk ke kotak ingatan di bawah. Perbaiki kata yang keliru terbaca sebelum lanjut.`,
        errBadType: "Gunakan foto berformat PNG, JPEG, atau WebP.",
        errSample: "Foto sampel gagal dimuat. Unggah fotomu sendiri atau ketik langsung.",
        errUnreadable:
          "Marrow tidak menemukan kata yang terbaca pada foto ini. Coba foto yang lebih terang dan rata, atau ketik langsung.",
        cameraTitle: "Ambil foto catatanmu",
        errReaderOffline:
          "Pembaca foto belum terunduh ke perangkat ini. Sambungkan internet sekali, atau ketik langsung ingatanmu.",
        cameraDesc:
          "Posisikan kertas rata di tempat terang. Foto tetap di perangkat ini kecuali kamu memilih baca online nanti.",
        cameraPreviewAria: "Pratinjau kamera langsung",
        cameraStarting: "Menyalakan kamera…",
        cameraSwitch: "Ganti kamera",
        cameraCancel: "Batal",
        cameraCapture: "Jepret foto",
        cameraUnsupported:
          "Browser ini tidak mendukung akses kamera langsung. Tutup jendela ini lalu gunakan Unggah foto.",
        cameraBlocked:
          "Izin kamera diblokir. Izinkan akses kamera di pengaturan browser, atau gunakan Unggah foto.",
        cameraNotFound: "Kamera tidak ditemukan di perangkat ini. Tutup jendela ini lalu gunakan Unggah foto.",
        cameraOtherErr: "Kamera belum bisa dinyalakan saat ini. Tutup jendela ini lalu gunakan Unggah foto.",
        cameraCaptureErr: "Gagal mengambil gambar dari kamera. Coba lagi atau unggah foto.",
        consentTitle: "Kirim foto ini untuk dibaca secara online?",
        consentP1:
          "Foto dikirim ke server Marrow lalu diteruskan ke layanan Google Gemini untuk mengubah tulisan tangan menjadi teks. Marrow tidak menyimpan fotomu.",
        consentP2:
          "Layanan gratis Google dapat menggunakan data yang diterima untuk meningkatkan produknya. Pastikan foto tidak menampilkan nama, wajah, atau nama sekolah.",
        consentCancel: "Batal",
        consentSend: "Kirim foto",
      },
      voice: {
        unsupported: "Dikte suara tidak didukung di browser ini. Beralih ke Ketik atau Foto kertas.",
        switchKeyboard: "Pindah ke Ketik",
        intro:
          "Jelaskan pelajaran dengan bersuara. Setiap kalimat yang selesai langsung ditambahkan ke kotak ingatan di bawah agar bisa kamu koreksi. Layanan suara browser yang mendengarkan, dan beberapa browser seperti Chrome mengirim audio ke servernya.",
        langLabel: "Bahasa yang akan diucapkan",
        start: "Mulai bicara",
        stop: "Berhenti bicara",
        listening: "Mendengarkan…",
        errors: {
          "not-allowed": "Akses mikrofon diblokir. Izinkan di pengaturan situs browser, atau ketik langsung.",
          "no-speech": "Tidak ada suara terdengar. Periksa mikrofon lalu coba lagi.",
          network: "Layanan suara browser membutuhkan internet. Ketik atau gunakan foto saat offline.",
          other: "Dikte berhenti tiba-tiba. Coba lagi atau ketik langsung.",
        },
      },
      confidence: {
        label: "Keyakinanku",
        valueText: (n: number) => `${n} persen`,
        quickPrompt: "Atau pilih nilai cepat",
      },
      results: {
        masteryTitle: "Istilah kunci semua gagasan ditemukan (100%)",
        masteryBody: (before: number) =>
          `Skormu naik dari ${before}% ke 100%. Coba ingat kembali gagasan ini pada hari ke-3 dan ke-7.`,
        twoGrades: "Dua nilai untuk jawaban yang sama",
        readFeedback: "Bacakan umpan balik",
        feedbackLanguageNote:
          "Judul gagasan dan kutipan materi contoh tetap dalam bahasa Inggris.",
        feedback: feedbackId,
        masteryAnnounced: (score: number) => `Skor sekarang ${score}%.`,
        summaryLine: (strict: number, marrow: number) => `Pemeriksa ketat ${strict}% · Marrow ${marrow}%`,
        practiceNow: (n: number) => `Latih ${n} gagasan yang masih terbuka`,
        showHint: "Tampilkan petunjuk dari pelajaran",
        calibrationLine: (jol: number, score: number, band: string) =>
          `Kamu merasa ${jol}% yakin. Ingatan pertamamu mendapat skor ${score}%. ${band}.`,
        whatRead: "Yang dibaca Marrow",
        underlinedLine: (n: number, wrong: number) =>
          `Digarisbawahi: ${n} bentuk kata berbeda yang dikenali Marrow. Pemeriksa ketat melewatkan ${wrong} di antaranya.`,
        editRecall: "Edit ingatan dan periksa lagi",
        ideaByIdea: "Gagasan per gagasan",
        needsOwnWords: "Perlu kata-katamu sendiri",
        fixedJustNow: "· cocok saat latihan",
        inYourWords: "Dari jawaban awalmu",
        copiedCardNote:
          "Ingatan ini menyalin teks pelajaran kata per kata. Edit ingatan dengan kalimatmu sendiri untuk memverifikasi pemahaman.",
        repairPlaceholder: "Tulis kalimat singkat dengan bahasamu sendiri…",
        repairShortErr: "Jawab dalam satu kalimat singkat dengan kata-katamu sendiri.",
        checkAnswer: "Periksa jawabanku",
        checkingAnswer: "Memeriksa…",
        keepProgress: "Simpan perkembanganmu",
        proofNameLabel: "Nama pada bukti belajar (opsional)",
        proofNamePlaceholder: "mis. Maya",
        downloadProof: "Unduh bukti belajar offline",
        proofHint: "Satu halaman web kecil berisi kedua nilai dan daftar kata yang diselamatkan. Bisa dibuka tanpa internet. Halamannya berbahasa Inggris.",
        copiedScheduleNote:
          "Tulis ulang ingatanmu dengan kata-kata sendiri terlebih dahulu untuk menjadwalkan pengingat ulasan.",
        practiceAgain: (ideas: number, dates: string) =>
          `Latih lagi ${ideas} gagasan pada ${dates}.`,
        addCalendar: "Tambahkan pengingat ulasan ke kalender",
        calendarHint: "Mengulang latihan pada hari ke-3 dan ke-7 membantu ingatan bertahan lebih lama.",
        nothingToSchedule: "Tidak ada yang perlu dijadwalkan: istilah kunci semua gagasan sudah ditemukan.",
        savedFor: "Tersimpan di perangkat ini untuk ",
        openQueue: "Buka antrean ulasan",
        removeSession: "Hapus sesi ini",
        notSaved: "Sesi ini tidak tersimpan di perangkat ini.",
        removeDialogTitle: "Hapus sesi tersimpan ini dari browser?",
        removeDialogBody:
          "Skor tersimpan dan pengingat ulasan berjarak untuk sesi ini akan dihapus dari perangkat. Hasil tetap terlihat di layar ini sampai kamu keluar.",
        removeCancel: "Batal",
        removeConfirm: "Hapus sesi",
        downloadedProof: (name: string) => `${name} sudah diunduh.`,
        downloadedIcs: (name: string) => `${name} sudah diunduh. Buka file itu untuk menambahkan pengingat ke kalender.`,
        downloadFailed: "Unduhan belum berhasil. Pastikan browser ini mengizinkan unduhan, lalu coba lagi.",
        andJoin: " dan ",
      },
    },
    review: {
      h1: "Antrean ulasan",
      lead: "Gagasan yang terlewat kembali hadir 3 dan 7 hari setelah sesi belajar. Mengingatnya kembali secara berjarak membuat pemahaman lebih tahan lama.",
      emptyBody: "Belum ada pengingat ulasan. Selesaikan satu sesi di Studio untuk menjadwalkan latihan hari ke-3 dan ke-7.",
      openStudio: "Buka Studio",
      dueToday: (n: number) => `Jatuh tempo hari ini (${n})`,
      dueEmpty: "Tidak ada yang jatuh tempo hari ini.",
      comingUp: (n: number) => `Akan datang (${n})`,
      comingEmpty: "Belum ada jadwal ulasan lainnya.",
      practiced: (n: number) => `Sudah dilatih (${n})`,
      guestProfile: "Pelajar tamu",
      profileHeading: (name: string) => `Pelajar di perangkat ini: ${name}`,
      profileDesc:
        "Berbagi perangkat? Setiap pelajar bisa menyimpan antrean terpisah dengan nama panggilan. Tanpa kata sandi, jadi jangan dipakai untuk data pribadi.",
      switchTo: (name: string) => `Pindah ke ${name}`,
      compare: "Bandingkan dengan pelajaran",
      switchLabel: "Ganti profil pelajar",
      nicknamePlaceholder: "mis. Budi",
      useProfile: "Pakai profil ini",
      dayReview: (days: number) => `Ulasan hari ke-${days}`,
      dueTodayBadge: "jatuh tempo hari ini",
      fromSession: (title: string) => `Dari ${title}`,
      sampleTitle: (title: string, name: string) => `${title} (contoh: ${name})`,
      markPracticed: "Aku sudah melatih ini dari ingatan",
      markUnpracticed: "Tandai belum dilatih",
      practiceInStudio: "Latih pelajaran di Studio",
      practiceNotesInStudio: "Tempel lagi catatanmu di Studio",
      savedSessions: (n: number) => `Sesi tersimpan (${n})`,
      sessionSummary: (date: string, rigid: number, meaning: number, updated: number | null, reminders: number) =>
        `${date} · ketat ${rigid}% · Marrow ${meaning}%${updated != null && updated !== meaning ? ` · setelah perbaikan ${updated}%` : ""} · ${reminders} pengingat`,
      remove: "Hapus",
      removeTitle: (title: string) => `Hapus “${title}”?`,
      removeBody: (reminders: number) =>
        `Skor tersimpan dan ${reminders} pengingat ulasan untuk sesi ini akan dihapus dari browser. Tindakan ini tidak bisa dibatalkan.`,
      removeCancel: "Batal",
      removeConfirm: "Hapus sesi",
      sharedTitle: "Perangkat bersama",
      sharedBody:
        "Sesi di daftar ini hanya tersimpan di browser ini: judul pelajaran, skor, dan pertanyaan ulasan. Hapus sebelum meminjamkan perangkat ke orang lain.",
    },
    limits: {
      h1: "Aksesibilitas & batas",
      lead: "AccessED Hacks menanyakan lima hal pada setiap proyek. Berikut jawaban Marrow, bukti pengujiannya, dan hal yang belum bisa dilakukan Marrow.",
      questions: [
        {
          q: "Apakah tugas utama bisa diselesaikan hanya dengan keyboard?",
          a: "Ya. Setiap kontrol adalah tombol, tautan, atau kolom formulir asli, serta grup radio dan tab yang mengikuti pola tombol panah. Tautan lompat ada di urutan pertama, ring fokus setebal 3 piksel, dan setiap perpindahan langkah memindahkan fokus ke judulnya.",
          evidence: [
            "Uji browser otomatis membuka sampel Maya, memperbaiki titik butanya, dan mengunduh bukti belajar hanya dengan keyboard.",
            "Tombol, tab, dan kolom teks utama minimal setinggi 44 piksel, dan pemeriksaan axe otomatis mencakup aturan ukuran target WCAG 2.2. Tidak ada fitur yang bergantung pada geser, hover, atau batas waktu.",
          ],
        },
        {
          q: "Apakah bisa digunakan tanpa mengandalkan warna atau suara saja?",
          a: "Ya. Setiap status selalu memadukan ikon dan teks bersama warnanya: Istilah kunci ditemukan, Dijelaskan sebagian, Titik buta. Fitur baca suara bersifat opsional, dan semua isinya tampil di layar.",
          evidence: [
            "Pemeriksaan axe otomatis tidak menemukan kegagalan kontras pada bagian yang bisa diukurnya. Teks di atas panel berwarna masih perlu diperiksa manual.",
            "Mode kontras tinggi (putih dan kuning di atas hitam) serta tiga ukuran teks tersedia di Kenyamanan baca.",
          ],
        },
        {
          q: "Apakah label, instruksi, dan umpan balik mudah dipahami?",
          a: "Setiap langkah punya satu tugas jelas, penanda posisi (Langkah 2 dari 4), dan satu instruksi sederhana. Pesan kesalahan muncul di dekat kolom atau tombol terkait dan menyebutkan langkah berikutnya.",
          evidence: [
            "Umpan balik mengutip kalimat pelajar sendiri sebagai bukti. Marrow tidak menuliskan jawaban menggantikan pelajar.",
            "Setiap kata yang diselamatkan menampilkan alasannya, seperti Dieja sesuai bunyi atau Kata bahasa Indonesia atau Spanyol.",
          ],
        },
        {
          q: "Apakah berjalan lancar di internet lambat, layar kecil, atau perangkat bersama?",
          a: "Ya. Aturan penilaian juga berjalan langsung di browser sehingga koneksi terputus tidak menghentikan sesi. Saat terhubung, catatan dan jawaban dikirim ke server Marrow sendiri untuk dinilai; server itu tidak punya basis data. Tidak ada login, dan satu tombol menghapus semua data Marrow di perangkat.",
          evidence: [
            "Mesin penilaian di browser mereproduksi hasil server pada seluruh kasus tolok ukur, diverifikasi lewat uji paritas otomatis.",
            "Halaman diuji pada lebar 320 dan 375 piksel tanpa gulir menyamping. Aplikasi tetap berjalan dari cache offline setelah kunjungan pertama.",
          ],
        },
      ],
      q5Title: "Apa bukti bahwa pelajar benar-benar belajar?",
      q5Body: (cases: number) =>
        `Marrow dibangun di atas dua metode belajar dengan bukti terkuat, latihan mengingat (practice testing) dan pengulangan berjarak (Dunlosky dkk., 2013). Keadilan diukur, bukan diasumsikan: tolok ukur berisi ${cases} ingatan sintetis membandingkan penilai ejaan ketat dengan Marrow memakai kunci gagasan yang sama.`,
      benchSummary: (passed: number, cases: number, falsePasses: number) =>
        `${passed} dari ${cases} kasus sintetis sesuai hasil yang diharapkan. Kasus anti-curang yang melewati batas skornya: ${falsePasses}.`,
      benchRegionAria: "Skor tolok ukur per kelompok ingatan",
      benchCaptionSr: (cases: number) =>
        `Perbandingan penilai ejaan ketat dengan Marrow pada ${cases} ingatan sintetis`,
      colGroup: "Kelompok ingatan",
      colCases: "Kasus",
      colStrict: "Penilai ketat",
      colStrictShort: "Ketat",
      colMarrow: "Marrow",
      q5Evidence: [
        "Skor adalah rata-rata tiap kelompok ingatan sintetis buatan tim, bukan hasil dari pelajar.",
        "Jawaban latihan yang menjawab isi pertanyaan menaikkan skor: sampel Maya naik dari 85% menjadi 100%. Jawaban yang hanya menyebut istilah, berkata “aku tidak tahu”, atau bertentangan dengan pelajaran tetap terbuka.",
        "Uji keyakinan menampilkan terlalu yakin atau kurang yakin, seperti Sam yang merasa 90% yakin atas skor 64%.",
      ],
      knownLimitsTitle: "Batasan yang diketahui",
      knownLimits: [
        "Pembacaan tulisan tangan online memakai layanan gratis Google Gemini yang dapat menggunakan foto untuk meningkatkan produknya. Marrow hanya menampilkan opsi online jika aktif di server, meminta izin terlebih dahulu, dan mengutamakan baca di perangkat.",
        "Pembacaan foto di perangkat masih kesulitan dengan tulisan sambung atau sangat berantakan. Selalu periksa teks sebelum dinilai.",
        "Dikte suara bergantung pada dukungan browser: beberapa browser tidak menyediakannya, dan browser seperti Chrome mengirim audio ke servernya. Tiap rekaman mendengarkan satu bahasa per sesi.",
        "Marrow memeriksa istilah kunci dan beberapa hubungan antargagasan. Empat pertanyaan contoh juga memeriksa hubungan antarkata, misalnya zat apa yang dipecah dan apa hasilnya. Jawaban benar dengan ungkapan yang berbeda bisa terlewat, dan jawaban yang keliru masih bisa lolos. Pertanyaan dari catatanmu hanya memeriksa istilah kunci. Bandingkan hasilnya dengan materi pelajaranmu.",
        "Dukungan istilah bahasa Indonesia dan Spanyol berupa daftar tetap 164 istilah belajar yang dipilih untuk pelajaran contoh.",
        "Pemeriksaan otomatis hanya menemukan sebagian masalah aksesibilitas, dan Marrow belum diuji langsung bersama pengguna pembaca layar.",
        "Seluruh pelajar, teks ingatan, dan foto dalam demo ini bersifat sintetis. Hasil bertanda tangan server berlaku 24 jam; setelah itu perbaikan berlanjut lokal di perangkat.",
      ],
      tryStudio: "Coba di Studio",
      suiteLabels: {
        dyslexia_phonetic: "Disleksia: dieja sesuai bunyi",
        dysgraphia_ocr_noise: "Disgrafia: tulisan tangan dibaca OCR",
        esl_codeswitch: "Pelajar bilingual (Indonesia / Spanyol)",
        partial_understanding: "Ejaan benar, gagasan kurang atau terbalik: tanpa nilai berlebih",
        anti_gaming: "Jawaban yang wajib gagal",
      } as Record<string, string>,
    },
    notFound: {
      title: "Halaman tidak ditemukan · Marrow",
      h1: "Halaman ini tidak ditemukan",
      body: "Tautan mungkin sudah lama atau keliru ketik. Antrean ulasan tersimpanmu tetap aman di perangkat ini.",
      cta: "Kembali ke beranda",
    },
    photoTabShort: "Foto",
    fileChecks: {
      photoTooBig: "Foto ini lebih dari 20 MB. Pilih foto yang lebih kecil atau ketik langsung.",
      notesTooBig: "File ini lebih dari 4 MB. Pilih file yang lebih kecil, atau tempel catatanmu.",
      notesWrongType: "Pilih file PDF atau teks, atau tempel catatanmu.",
    },
  },
} as const;

// The engine's question for an idea taken from the learner's notes (lib/engine/extract.ts):
// a fill-in sentence now, the older open question in reviews saved before it.
const NOTES_QUESTION = /^What do your notes say about (.+)\?$/;
const NOTES_CLOZE = /^What is missing here\? Answer in your own words: “(.+)”$/;

export function useT() {
  const { lang } = usePrefs();
  const t = MESSAGES[lang];

  function formatDay(iso: string) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat(t.localeTag, {
      weekday: "long",
      month: "long",
      day: "numeric",
    }).format(new Date(y, m - 1, d));
  }

  function formatShortDate(iso: string) {
    return new Intl.DateTimeFormat(t.localeTag, {
      month: "long",
      day: "numeric",
    }).format(new Date(iso));
  }

  function formatNumber(n: number) {
    return new Intl.NumberFormat(t.localeTag).format(n);
  }

  function displayProfile(name: string) {
    return name === "Guest learner" ? t.review.guestProfile : name;
  }

  /** A practice question in the interface language, or null when there is only the English one. */
  function question(prompt: string): string | null {
    if (lang === "en") return prompt;
    const notes = prompt.match(NOTES_QUESTION);
    // A question built from the learner's own notes keeps their words in an Indonesian frame.
    if (notes) return `Apa isi catatanmu tentang ${notes[1].replaceAll(" and ", " dan ")}?`;
    const cloze = prompt.match(NOTES_CLOZE);
    if (cloze) return `Apa yang hilang di sini? Jawab dengan kata-katamu sendiri: “${cloze[1].replaceAll("[blank]", "[kosong]")}”`;
    return practiceId.get(prompt)?.prompt ?? null;
  }

  return {
    lang,
    t,
    ttsLang: t.ttsLang,
    formatDay,
    formatShortDate,
    formatNumber,
    displayProfile,
    question,
  };
}
