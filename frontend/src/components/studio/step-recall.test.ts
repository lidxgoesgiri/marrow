import { describe, expect, it } from "vitest";

import { onlyUnsure } from "@/components/studio/step-recall";

describe("a recall that only says the learner does not remember", () => {
  it.each([
    ["I really do not remember anything from this lesson.", true],
    ["I don't know.", true],
    ["Saya tidak ingat apa-apa.", true],
    ["I don't remember much, but glucose and oxygen go in.", false],
    ["Glucose and oxygen go in.", false],
    ["What is voltage? How does current flow?", true],
    ["What goes into the cell? Glucose and oxygen go in.", false],
    ["", false],
  ])("%s", (text, expected) => expect(onlyUnsure(text)).toBe(expected));
});
