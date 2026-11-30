export default {
  id: "omp",
  label: "omp",
  images: "path",
  mirror: false,
  // An ask form is read from the session's log (the reader's `ask`) and answered whole, not read off the screen. Its other prompts are
  // dialogs in a box (an approval, a confirmation, a plan's review, a picker, a console), read off the screen. An approval the screen
  // can't be read for is drawn from the log (the reader's `approval`) and given with `approve`, the key that approves wherever the
  // dialog's cursor is.
  prompt: { form: "log", boxed: true, approve: "ctrl+q" },
  box: null,
  skills: { triggers: ["/"], invoke: "/", commands: true, user: ["~/.omp/agent/skills", "~/.agents/skills"], project: [".omp/skills", ".agents/skills"], skip: [] },
  status: { model: "switch", effort: "effort" },
  reader: "omp",
  // The file omp/herdr-chat-live.ts keeps the activity in, in the folder named after the session's log.
  live: "__live.json",
};
