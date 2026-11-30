import { Said, SAID_FOR } from "../mods/herdr-chat/model/said.js";

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const s = new Said();
check("nothing is shown until something is said", s.shown("a", 0), "");
s.say("a", "Send failed", 1000);
check("what was said shows in the session it was said in, for as long as reads go on meanwhile", [s.shown("a", 1000), s.shown("a", 1000 + SAID_FOR - 1)], ["Send failed", "Send failed"]);
check("not in another session", s.shown("b", 2000), "");
check("and not for ever", s.shown("a", 1000 + SAID_FOR), "");
s.say("a", "Send failed", 5000);
s.say("a", "", 6000);
check("the next thing the person does there takes it back", s.shown("a", 6001), "");
s.say("a", "First", 7000);
s.say("b", "Second", 8000);
check("the latest word is the one kept", [s.shown("a", 8001), s.shown("b", 8001)], ["", "Second"]);

process.exit(failed ? 1 : 0);
