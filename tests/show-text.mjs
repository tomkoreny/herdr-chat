import { cardText } from "../omp/herdr-chat-live.ts";
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

// A clipboard write (OSC 52), a screen clear, a one-byte CSI and a NUL, as a card's HTML could carry them.
const rows = cardText(`<h2>Checks\u001b]52;c;cHduZWQ=\u0007</h2><p>2 of 3\u001b[2J pass\u009b31m and\u0000 one &amp; fails</p>
<table><tr><th>Host</th><th>Result</th></tr><tr><td>nixos</td><td>ok</td></tr></table>
<details><summary>Why</summary><ul><li>One\treason</li></ul></details><button>Run it again</button>`, 40);
check("a card's rows for OMP's terminal are its text, a line per block, with none of its control characters", rows,
  ["Checks]52;c;cHduZWQ=", "2 of 3[2J pass31m and one & fails", "Host │ Result", "nixos │ ok", "▸ Why", "• One reason", "[ Run it again ]"]);

process.exit(failed ? 1 : 0);
