// Shared terminal styling helpers: colors, boxes, spinners, and status lines.
// Output is ASCII-only so it stays readable in every Windows terminal.
import pc from "picocolors";
import ora from "ora";
import boxen from "boxen";
import { unicode } from "@clack/prompts";

export { pc as color };

let activeSpinner = null;

// Print without breaking an active spinner line.
function emit(fn) {
  if (activeSpinner?.isSpinning) {
    activeSpinner.clear();
    fn();
    activeSpinner.render();
  } else {
    fn();
  }
}

// Fit panels to the current terminal width (full screen, split screen, etc.).
export function panelWidth() {
  const columns = process.stdout.columns || 80;
  return Math.max(24, columns - 2);
}

// Inner content width of a panel (border + left/right padding take 4 columns).
export function panelInnerWidth() {
  return Math.max(20, panelWidth() - 4);
}

// Word-wrap text to a width with a hanging indent on continuation lines.
// Long words like URLs are split at "/" boundaries when possible.
export function wrapLine(text, width, firstIndent = "", nextIndent = firstIndent) {
  const limit = Math.max(12, width);
  const words = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return [firstIndent.trimEnd()];

  const lines = [];
  let prefix = firstIndent;
  let current = "";

  const pushCurrent = () => {
    lines.push(`${prefix}${current}`.trimEnd());
    prefix = nextIndent;
    current = "";
  };

  for (let word of words) {
    while (word.length > 0) {
      const available =
        limit - prefix.length - current.length - (current ? 1 : 0);
      if (word.length <= available) {
        current += (current ? " " : "") + word;
        word = "";
      } else if (current && word.length <= limit - nextIndent.length) {
        pushCurrent();
      } else if (available <= 0) {
        pushCurrent();
      } else {
        let cut = word.lastIndexOf("/", available);
        if (cut < Math.max(8, Math.floor(available / 2))) cut = available;
        else cut += 1;
        const piece = word.slice(0, cut);
        current += (current ? " " : "") + piece;
        word = word.slice(cut);
        pushCurrent();
      }
    }
  }
  if (current) pushCurrent();
  return lines;
}

export function section(title) {
  const rule = "=".repeat(panelWidth());
  emit(() => {
    console.log("");
    console.log(pc.cyan(rule));
    console.log(pc.bold(pc.cyan(title)));
    console.log(pc.cyan(rule));
  });
}

export function line(text = "") {
  emit(() => console.log(`   ${text}`));
}

export function bullet(text) {
  emit(() => console.log(`   ${pc.dim("-")} ${text}`));
}

export function info(text) {
  emit(() => console.log(`   ${pc.cyan("[i]")} ${text}`));
}

export function success(text) {
  emit(() => console.log(`   ${pc.green("[ok]")} ${text}`));
}

export function warn(text) {
  emit(() => console.log(`   ${pc.yellow("[!]")} ${text}`));
}

export function error(text) {
  emit(() => console.log(`   ${pc.red("[x]")} ${text}`));
}

// ASCII-safe bordered box that looks good in every terminal.
export function panel(content, options = {}) {
  const { borderColor = "cyan", width = panelWidth(), ...rest } = options;
  return boxen(String(content), {
    borderStyle: unicode ? "round" : "classic",
    borderColor,
    padding: { top: 0, bottom: 0, left: 1, right: 1 },
    margin: { top: 0, bottom: 0, left: 0, right: 0 },
    width,
    ...rest,
  });
}

export function printPanel(content, options = {}) {
  const box = panel(content, options);
  emit(() => console.log(box));
}

// A stronger box for the main answer so it stands out from the other sections.
export function answerPanel(content, options = {}) {
  const { width = panelWidth(), ...rest } = options;
  const asciiAnswerBorder = {
    topLeft: "#",
    topRight: "#",
    bottomLeft: "#",
    bottomRight: "#",
    top: "=",
    bottom: "=",
    left: "#",
    right: "#",
  };
  return boxen(String(content), {
    borderStyle: unicode ? "double" : asciiAnswerBorder,
    borderColor: "greenBright",
    title: pc.bold(" ANSWER "),
    titleAlignment: "left",
    titleColor: "greenBright",
    padding: { top: 1, bottom: 1, left: 1, right: 1 },
    margin: { top: 0, bottom: 0, left: 0, right: 0 },
    width,
    ...rest,
  });
}

// Run an async task with an ASCII spinner (skipped when output is not a TTY).
export async function withSpinner(text, task) {
  if (!process.stdout.isTTY) return await task();

  const spinner = ora({ text, spinner: "line", color: "cyan" }).start();
  activeSpinner = spinner;
  try {
    const result = await task();
    if (activeSpinner === spinner) activeSpinner = null;
    spinner.stop();
    return result;
  } catch (err) {
    if (activeSpinner === spinner) activeSpinner = null;
    spinner.stop();
    throw err;
  }
}
