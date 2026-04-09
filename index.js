// CLI entry point.
// Usage: node index.js "your research question here"
import "dotenv/config";
import { runResearch } from "./graph.js";

const question = process.argv.slice(2).join(" ");

if (!question) {
  console.log('Usage: node index.js "your research question here"');
  process.exit(1);
}

await runResearch(question);
