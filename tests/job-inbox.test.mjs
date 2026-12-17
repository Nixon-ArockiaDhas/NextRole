import test from "node:test";
import assert from "node:assert/strict";
import {
  listingKey,
  letterDraft,
  letterOverlap,
} from "../src/services/job-inbox.ts";

test("board tracking parameters merge without losing posting identifiers", () => {
  const a = listingKey("https://example.com/job?utm_source=abc&id=42&gh_src=1");
  assert.equal(a, listingKey("https://example.com/job?id=42"));
  assert.notEqual(a, listingKey("https://example.com/job?id=43"));
});
test("draft substitutions preserve the candidate's text and don't invent skills", () => {
  assert.equal(
    letterDraft("{title}, {company}: {skills}.", "Designer", "Example", [
      "Figma",
    ]),
    "Designer, Example: Figma.",
  );
  assert.equal(
    letterDraft("Dear team,", "Designer", "Example", []),
    "Application for Designer at Example\n\nDear team,",
  );
});
test("letter evidence is distinct and ignores placeholders and common words", () => {
  assert.deepEqual(
    letterOverlap(
      "{company} with Figma figma and research",
      "Company with research, Figma.",
    ),
    ["figma", "research"],
  );
});
