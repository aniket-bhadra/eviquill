#!/usr/bin/env node
import "dotenv/config";
import {
  text,
  isCancel,
  cancel,
  updateSettings,
  unicode,
} from "@clack/prompts";
import { runResearch } from "./graph.js";
import { panel, error, line, color as pc } from "./ui.js";

// Keep prompt borders/guides only where the terminal can render them.
updateSettings({ withGuide: unicode });

console.log(
  panel(
    [
      pc.bold(pc.cyan("AI RESEARCH AGENT")),
      pc.dim("Plan -> Search -> Review sources -> Read -> Notes -> Write -> Audit"),
      "",
      "Type a question in English. Press Enter or type exit to quit.",
    ].join("\n"),
  ),
);

while (true) {
  const answer = await text({
    message: "Research question",
    placeholder: "e.g. Is software engineering still a good career in the AI era?",
  });

  if (isCancel(answer)) {
    cancel("Exiting research agent.");
    break;
  }

  const question = String(answer).trim();
  const word = question.toLowerCase();
  if (!question || word === "exit" || word === "quit") {
    console.log("\nExiting research agent.");
    break;
  }

  try {
    await runResearch(question);
  } catch (err) {
    error(`Research failed: ${err.message}`);
    line("You can try another question.");
  }

  console.log("");
}

// Make sure the program really stops, even if a network connection is still open.
process.exit(0);
