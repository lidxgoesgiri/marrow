// The grading engine writes its sentences in English, the same on the device and the server.
// This turns the engine's own wording into Indonesian for display. Text taken from the lesson
// (definitions, questions, hints, key terms) stays in the lesson's language.

const list = (terms: string) => terms.replace(/,? and /, " dan ");

const RULES: [RegExp, (m: RegExpMatchArray) => [string, string]][] = [
  [/^You used the key terms of this idea\.$/, () => ["Kamu memakai istilah kunci gagasan ini.", ""]],
  [
    /^You used the key terms of this idea\. Marrow read “(.+)” as “(.+)”\.$/,
    (m) => [`Kamu memakai istilah kunci gagasan ini. Marrow membaca “${m[1]}” sebagai “${m[2]}”.`, ""],
  ],
  [/^Not in your recall yet\. (.+)$/, (m) => ["Belum ada di jawabanmu.", m[1]]],
  [
    /^You mentioned (.+)\. Part of this idea is still missing\. Ask yourself: (.+)$/,
    (m) => [`Kamu menyebut ${list(m[1])}. Sebagian gagasan ini masih kurang. Tanyakan pada dirimu:`, m[2]],
  ],
  [
    /^Check the claims together\. One part conflicts with the lesson\. Try one consistent explanation\. (.+)$/,
    (m) => ["Periksa semua pernyataanmu. Ada bagian yang bertentangan dengan pelajaran. Coba jelaskan lagi secara konsisten.", m[1]],
  ],
  [
    /^Check this idea: your answer goes against the lesson\. (.+)$/,
    (m) => ["Periksa gagasan ini: jawabanmu bertentangan dengan pelajaran.", m[1]],
  ],
  [
    /^You named the key terms of this idea\. Now explain it in a sentence: (.+)$/,
    (m) => ["Kamu menyebut istilah kunci gagasan ini. Sekarang jelaskan dalam satu kalimat:", m[1]],
  ],
  [
    /^Those are key words of this idea\. Now say it as a full sentence, the way you would explain it to a friend\.$/,
    () => ["Itu kata kunci gagasan ini. Sekarang ucapkan dalam kalimat utuh, seperti menjelaskan kepada teman.", ""],
  ],
  [
    /^That is fine\. Open the hint, read it once, then say the idea in your own words\.$/,
    () => ["Tidak apa-apa. Buka petunjuk, baca sekali, lalu ucapkan gagasannya dengan kata-katamu sendiri.", ""],
  ],
  [
    /^You named a key term\. Now answer the question in a sentence: (.+)$/,
    (m) => ["Kamu menyebut satu istilah kunci. Sekarang jawab pertanyaannya dalam satu kalimat:", m[1]],
  ],
  [
    /^Marrow could not match this to the lesson check\. Compare it with the hint, then try other words: (.+)$/,
    (m) => ["Marrow belum bisa mencocokkan jawaban ini dengan kriteria latihan. Bandingkan dengan petunjuk, lalu coba kata-kata lain:", m[1]],
  ],
  [/^Your answer matches the lesson check\.$/, () => ["Jawabanmu cocok dengan kriteria latihan.", ""]],
  [
    /^Your answer matches the lesson check\. Marrow read “(.+)” as “(.+)”\.$/,
    (m) => [`Jawabanmu cocok dengan kriteria latihan. Marrow membaca “${m[1]}” sebagai “${m[2]}”.`, ""],
  ],
  [/^Closer\. Part of this idea is still missing\. Hint: (.+)$/, (m) => ["Makin dekat. Sebagian gagasan ini masih kurang. Petunjuk:", m[1]]],
  [/^Not yet\. Hint: (.+)$/, (m) => ["Belum tepat. Petunjuk:", m[1]]],
  [
    /^This matches the lesson word for word, so it does not count yet\. Explain it in your own words\.$/,
    () => ["Ini sama persis dengan teks pelajaran, jadi belum dihitung. Jelaskan dengan kata-katamu sendiri.", ""],
  ],
  [
    /^Write a few words about this idea, then check again\.$/,
    () => ["Tulis beberapa kata tentang gagasan ini, lalu periksa lagi.", ""],
  ],
  [
    /^That matches the hint word for word\. Try saying it in your own words\.$/,
    () => ["Itu sama persis dengan petunjuknya. Coba ucapkan dengan kata-katamu sendiri.", ""],
  ],
];

// The hint for a fill-in question built from the learner's own notes (lib/engine/extract.ts).
const CLOZE_HINT = /^The missing words? starts? with (.+)\.$/;

/** That hint in Indonesian, or null when the text is not one. */
export function clozeHintId(hint: string): string | null {
  const m = hint.match(CLOZE_HINT);
  return m ? `Kata yang hilang diawali huruf ${list(m[1])}.` : null;
}

/** [the engine's own sentence, lesson text], both as written in English. */
export function feedbackEn(text: string): [string, string] {
  const lesson = feedbackId(text)[1];
  return lesson && lesson !== text ? [text.slice(0, -lesson.length).trim(), lesson] : [text, ""];
}

/** [Indonesian sentence, lesson text left as written]. Unknown wording is returned unchanged as lesson text. */
export function feedbackId(text: string): [string, string] {
  for (const [pattern, build] of RULES) {
    const match = text.match(pattern);
    if (match) return build(match);
  }
  return ["", text];
}
