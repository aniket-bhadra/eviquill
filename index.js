import "dotenv/config";
import readlineSync from "readline-sync";
import { runResearch } from "./graph.js";

while (true) {
  const question = readlineSync
    .question("\nEnter your research question (or press Enter to exit): ")
    .trim();

  if (!question) {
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
