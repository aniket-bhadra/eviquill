// entry point.
import "dotenv/config";
import readlineSync from "readline-sync";
import { runResearch } from "./graph.js";

const question = readlineSync.question("Enter your research question: ").trim();

if (!question) {
  console.log("No question provided. Exiting.");
  process.exit(1);
}



await runResearch(question);