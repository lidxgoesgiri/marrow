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
    /^Check the direction: your answer says the opposite of the lesson\. (.+)$/,
    (m) => ["Periksa arahnya: jawabanmu menyatakan kebalikan dari pelajaran.", m[1]],
  ],
  [/^Fixed\. You now cover every part of this idea\.$/, () => ["Sudah benar. Kamu kini mencakup semua bagian gagasan ini.", ""]],
  [
    /^Fixed\. You now cover every part of this idea\. Marrow read “(.+)” as “(.+)”\.$/,
    (m) => [`Sudah benar. Kamu kini mencakup semua bagian gagasan ini. Marrow membaca “${m[1]}” sebagai “${m[2]}”.`, ""],
  ],
  [/^Closer\. Part of this idea is still missing\. Hint: (.+)$/, (m) => ["Makin dekat. Sebagian gagasan ini masih kurang. Petunjuk:", m[1]]],
  [/^Not yet\. Hint: (.+)$/, (m) => ["Belum tepat. Petunjuk:", m[1]]],
];

/** [Indonesian sentence, lesson text left as written]. Unknown wording is returned unchanged as lesson text. */
export function feedbackId(text: string): [string, string] {
  for (const [pattern, build] of RULES) {
    const match = text.match(pattern);
    if (match) return build(match);
  }
  return ["", text];
}
