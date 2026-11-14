import "dotenv/config";
import readlineSync from "readline-sync";
import { runResearch } from "./graph.js";

while (true) {
  const question = readlineSync
    .question(
      "\nEnter your research question in English (type exit or press Enter to quit): ",
    )
    .trim();

  // Quit on an empty line, "exit", or "quit".
  const word = question.toLowerCase();
  if (!question || word === "exit" || word === "quit") {
    console.log("Exiting research agent.");
    break;
  }

  try {
    await runResearch(question);
  } catch (error) {
    console.error("\nResearch failed:", error.message);
    console.log("You can try another question.");
  }
}

// Make sure the program really stops, even if a network connection is still open.
process.exit(0);
