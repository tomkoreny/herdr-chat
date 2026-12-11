import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { stage } from "./stage.mjs";
const s = stage();
const herdr = join(s.dir, "node_modules", "herdr", "index.js");
writeFileSync(herdr, readFileSync(herdr, "utf8")
  .replace("shared = () => null, setShared = () => {}", "shared = k => globalThis.store[k] ?? null, setShared = (k, v) => { globalThis.store[k] = v; }"));
globalThis.store = {};
const { savedDraft, storeDraft, keptImages, recoverDraft, draftLabel } = await s.load("draft.js");
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};
const pic = { name: "shot.png", file: "/h/cache/herdr-chat/a.png", rel: "cache/herdr-chat/a.png" };

storeDraft("s1", { text: "look at this", attachments: [{ ...pic, extra: "dropped" }] });
check("a kept draft brings its images back after a reload", savedDraft("s1"), { text: "look at this", attachments: [pic] });
storeDraft("s2", { text: "", attachments: [pic] });
check("a draft that's only an image is kept", savedDraft("s2"), { text: "", attachments: [pic] });
check("an image-only draft is labeled with its filename", draftLabel(savedDraft("s2")), "shot.png");
check("images in kept drafts are spared from cache pruning", keptImages(), [pic.file, pic.file]);
storeDraft("s1", { text: "", attachments: [] });
check("an emptied draft is forgotten", savedDraft("s1"), null);
globalThis.store["herdr-chat.drafts"] = { old: "text from before images were kept" };
check("a draft saved as plain text still loads", savedDraft("old"), { text: "text from before images were kept", attachments: [] });
check("plain-text drafts keep no images", keptImages(), []);
const writing = { text: "different question", attachments: [] }, failedDraft = { text: "inspect this", attachments: [pic] };
storeDraft("s2", recoverDraft(writing, failedDraft));
check("a late send failure keeps the new message and saves the failed text with its own image", savedDraft("s2"), { ...writing, saved: [failedDraft] });
check("recoverable images stay out of cache pruning", keptImages(), [pic.file]);
storeDraft("s3", recoverDraft({ text: "", attachments: [] }, failedDraft));
check("an empty composer takes the failed message back immediately", savedDraft("s3"), failedDraft);
storeDraft("s4", { ...writing, saved: [{ text: "  \n ", attachments: [] }] });
const [spaces] = savedDraft("s4").saved;
check("a whitespace-only draft has a restore label after reload and keeps its exact text",
  [draftLabel(spaces), spaces.text], ["Whitespace only", "  \n "]);

s.cleanup();
process.exit(failed ? 1 : 0);
