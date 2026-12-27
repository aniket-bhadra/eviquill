<p align="center">
  <img src="READMEASSETS/demo-logo.png" alt="EviQuill logo" width="100%"/>
</p>

<p align="center"><strong>Research with evidence - every claim traced to its source.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/eviquill"><img src="https://img.shields.io/npm/v/eviquill?color=34C08B" alt="npm version"/></a>
  <img src="https://img.shields.io/badge/license-MIT-34C08B" alt="MIT license"/>
  <img src="https://img.shields.io/badge/node-%3E%3D22.22.2-34C08B" alt="Node.js version"/>
  <img src="https://img.shields.io/badge/built%20with-LangGraph.js-34C08B" alt="Built with LangGraph.js"/>
</p>

**EviQuill** is an open-source terminal research agent built with LangGraph.js. Ask a research question in English and it plans the work, searches the web, pauses for your source review, reads full pages, extracts exact evidence quotes, writes a report, and audits every factual sentence against its sources before saving the result.

> The name comes from **evidence + quill**. The quill stands for written research; the trace stands for provenance and verification.

<img src="READMEASSETS/demo-preview.png" alt="EviQuill running in the terminal" width="100%"/>

## ✨ Highlights

- **Human review after every search round.** Inspect sources, block domains, add extra queries, or cancel before any page is read.
- **Evidence notes with verified quotes.** Every note pairs a short fact with an exact quote that code confirms exists in the source text.
- **Two-model claim audit.** One model audits claims; code checks links, quotes, and numbers; a second model checks whether the quote really means the claim.
- **Coverage critique loop.** A critic checks sub-question coverage and balance, then sends follow-up queries back through search and human review.
- **Provider fallback.** Gemini, Groq, and Cloudflare Workers AI models are routed per stage, so one rate limit or outage does not have to stop the run.
- **Readable output.** ASCII-safe terminal UI with responsive panels, a prominent `ANSWER` box, and a saved Markdown report with a full claim audit.

## 🎞️ Demo

### Ask a question

<img src="READMEASSETS/GIFs/demo-01.gif" alt="Asking a question and watching EviQuill plan and search" width="100%"/>

### Review the sources

<img src="READMEASSETS/GIFs/demo-02.gif" alt="Blocking a domain and adding a search query during review" width="100%"/>

### Read the audited report

<img src="READMEASSETS/GIFs/demo-03.gif" alt="The final answer and claim audit" width="100%"/>

## 📷 Screenshots

| Start screen                                                      | Source review                                                  |
| ----------------------------------------------------------------- | -------------------------------------------------------------- |
| <img src="READMEASSETS/demo-01.png" alt="EviQuill start screen"/> | <img src="READMEASSETS/demo-02.png" alt="Source review menu"/> |

| Answer                                                 | Claim audit                                             |
| ------------------------------------------------------ | ------------------------------------------------------- |
| <img src="READMEASSETS/demo-03.png" alt="Answer box"/> | <img src="READMEASSETS/demo-04.png" alt="Claim audit"/> |

## ⚙️ How it works

<img src="READMEASSETS/demo-flow.png" alt="EviQuill agent flow: translate, search, review, read, take notes, summarize, critique, verify, save" width="100%"/>

| Stage      | File           | What happens                                                                                                                                                                                  |
| ---------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Translate  | `translate.js` | Splits the question into up to 5 sub-questions and plans up to 4 English search queries from different angles: general, supporting, opposing, and additional.                                 |
| Search     | `search.js`    | Runs Tavily searches in parallel, filters blocked domains, keeps up to 2 results per query, and deduplicates URLs across rounds.                                                              |
| Review     | `review.js`    | Pauses with LangGraph `interrupt()` and shows the latest queries and collected sources. You decide what happens next.                                                                         |
| Read       | `read.js`      | Fetches unread pages 4 at a time, extracts article text with Readability/JSDOM, keeps up to 5000 characters per page, and falls back to the search snippet if a page cannot be read.          |
| Take notes | `notes.js`     | Extracts up to 3 evidence notes per source. Each note is a short fact plus an exact quote verified by code against the page text.                                                             |
| Summarize  | `summarize.js` | Writes a short English report from evidence notes only, with one source link per factual sentence. Empty or unlinked drafts are rejected and the next model is tried.                         |
| Critique   | `critique.js`  | Checks whether the report answers each sub-question with source-backed evidence and includes both supporting and opposing evidence. Suggests up to 2 follow-up queries when coverage is thin. |
| Verify     | `verify.js`    | Audits every factual sentence, validates citations and quotes in code, runs a second-model meaning check, and records verdicts.                                                               |
| Save       | `report.js`    | Prints the terminal report and writes the Markdown file to `reports/report-<timestamp>.md`.                                                                                                   |

The search/critique loop runs at most 3 search rounds: 1 planned round plus up to 2 critic retries. Every retry goes back through `search -> review`, so you see new sources before any page is read. Extra queries added during review do not use up a retry round.

## 🔍 The claim audit

Every factual sentence must pass three checks before it counts as supported:

1. **Auditor model.** Using only the evidence notes (fact, exact quote, source URL), an LLM marks each sentence as `supported`, `contradicted`, `unsupported`, or `not_a_claim`.
2. **Code checks.**
   - The sentence contains a Markdown source link.
   - The linked URL matches the source URL chosen by the auditor.
   - The source URL is one EviQuill actually collected.
   - The quote appears in the source text after normalizing case, quotes, dashes, and whitespace.
   - Quotes that are only questions are rejected.
   - Every percentage or decimal number in the sentence appears in the quote.
3. **Meaning check.** A different model compares the quote against the claim, with nearby context to resolve pronouns. The answer must be `yes`; `partly` or `no` downgrades the claim to `unsupported`.

| Verdict      | Example: the report says "AI makes coding faster" |
| ------------ | ------------------------------------------------- |
| Supported    | The source says AI speeds up coding.              |
| Unsupported  | The source and notes do not mention speed.        |
| Contradicted | The source says AI did not speed up coding.       |

Each audited claim shows the claim, the exact quote, and the source link.

> The audit is an automated quality layer, not a guarantee of truth. For high-stakes decisions, read the quotes and open the original sources.

## 📦 Requirements

- Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`
- npm
- Internet connection
- API keys for all four variables' providers below

| Variable                | Purpose                                 |
| ----------------------- | --------------------------------------- |
| `TAVILY_API_KEY`        | Web search                              |
| `GOOGLE_API_KEY`        | Google Gemini models                    |
| `GROQ_API_KEY`          | Groq GPT-OSS and Qwen models            |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Workers AI account for Gemma |
| `CLOUDFLARE_API_TOKEN`  | Cloudflare Workers AI token for Gemma   |

EviQuill is tuned for free-tier limits and spreads calls across providers.

## 🚀 Quick start

EviQuill is available on [npm](https://www.npmjs.com/package/eviquill).

### Run with npx (recommended)

In the folder you want to work in, create a `.env` file:

```env
TAVILY_API_KEY=
GOOGLE_API_KEY=
GROQ_API_KEY=
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
```

Fill in your keys, then run:

```bash
npx eviquill
```

### Run from source

```bash
git clone https://github.com/aniket-bhadra/eviquill.git
cd eviquill
npm install
cp .env.example .env            # macOS / Linux
# Copy-Item .env.example .env   # Windows PowerShell
```

Fill in the keys in `.env`, then start the CLI:

```bash
npm start
```

Type a research question in English and press Enter. Type `exit` or `quit` to leave. Pressing Ctrl+C during review cancels the research and saves nothing.

## 🧑‍⚖️ Human review

After every search round, EviQuill shows the latest queries, blocked domains, and numbered sources. Choose one:

- **Continue** - read the pages and continue. If no sources remain, you are asked to add queries first.
- **Block sites/domains** - enter comma-separated domains such as `example.com, badsite.org`. Matching sources and notes are removed, and future searches skip them.
- **Add extra search queries** - add up to 4 queries. They search immediately and return to review.

The default blocklist is `youtube.com`, `youtu.be`, `studocu.com`, and `docsity.com`.

## 🤖 Models and fallbacks

Model choices live in `model.js`; retry behavior lives in `llmCall.js`. Each stage tries its main model, then backups in order. If a provider asks for a wait of 40 seconds or less, EviQuill waits and retries once before moving on.

| Stage           | Main                                                 | Fallbacks                      |
| --------------- | ---------------------------------------------------- | ------------------------------ |
| Plan            | Cloudflare Gemma 4 (`@cf/google/gemma-4-26b-a4b-it`) | Gemini 3.5 Flash Lite          |
| Evidence notes  | Gemini 3.5 Flash Lite                                | Gemma 4, Groq GPT-OSS 20B      |
| Report writer   | Gemini 3.5 Flash Lite                                | Groq GPT-OSS 120B, Gemma 4     |
| Coverage critic | Gemini 3.5 Flash Lite                                | Gemma 4                        |
| Claim auditor   | Gemini 3.5 Flash Lite                                | Groq Qwen 3.8 27B, Gemma 4     |
| Meaning judge   | Groq GPT-OSS 120B                                    | Gemma 4, Gemini 3.5 Flash Lite |

## 📄 Output

The terminal shows a header with source and claim counts, an `ANSWER` box, the claim audit (problem claims first), and the path of the saved file. Reports are saved as `reports/report-<timestamp>.md` with the answer, claim audit, and source list.

## 🔧 Configuration

Limits are constants in `config.js`. Restart EviQuill after editing them.

| Constant                   | Default | Meaning                             |
| -------------------------- | ------- | ----------------------------------- |
| `MAX_SEARCH_ROUNDS`        | 3       | Total search rounds                 |
| `MAX_SUB_QUESTIONS`        | 5       | Sub-questions kept from the planner |
| `MAX_QUERIES`              | 4       | Planned queries in round 1          |
| `SEARCH_RESULTS_PER_QUERY` | 5       | Results requested per query         |
| `KEEP_PER_QUERY`           | 2       | Results kept per query              |
| `MAX_RETRY_QUERIES`        | 2       | Critic queries per retry round      |
| `MAX_USER_QUERIES`         | 4       | Extra queries per review            |
| `MAX_PAGE_CHARS`           | 5000    | Page text kept per source           |
| `READ_BATCH_SIZE`          | 4       | Pages fetched at once               |
| `PAGE_FETCH_TIMEOUT_MS`    | 12000   | Page fetch timeout                  |
| `MAX_NOTES_PER_SOURCE`     | 3       | Notes per source                    |
| `NOTES_BATCH_SIZE`         | 2       | Sources processed at once           |

## 🗂️ Project layout

```text
.
|- index.js          CLI entry point, banner, and question loop
|- graph.js          LangGraph state graph, MemorySaver, runResearch
|- translate.js      Sub-question and search-query planner
|- search.js         Tavily search, blocklist, URL deduplication
|- review.js         Human review UI and state updates
|- read.js           Page fetching and text extraction
|- notes.js          Evidence notes and quote validation
|- summarize.js      Report writer and draft validation
|- critique.js       Coverage critic and retry queries
|- verify.js         Claim audit, code checks, meaning judge
|- checks.js         Shared quote and number checks
|- report.js         Terminal report and Markdown saving
|- llmCall.js        Model fallback and rate-limit retry
|- model.js          Provider clients and model routing
|- config.js         Limits and batch sizes
|- ui.js             Panels, spinners, and styling helpers
|- jsonHelpers.js    Response text and JSON parsing
|- .env.example      Environment variable template
```

## 🤝 Contributing

Contributions are welcome.

1. Fork the repository and create a feature branch.
2. Keep changes focused and explain the behavior change.
3. Keep terminal and Markdown output ASCII-safe.
4. Test UI changes at narrow, half-screen, and full widths.
5. Run `node --check <file>` on changed files.
6. Never commit `.env`, API keys, or generated reports.
7. Open a pull request.

## 📜 License

Released under the [MIT License](LICENSE).

## 📬 Contact

**Maintainer:** Aniket Bhadra

- GitHub - [aniket-bhadra](https://github.com/aniket-bhadra)
- LinkedIn - [aniket-bhadra](https://www.linkedin.com/in/aniket-bhadra/)
- Email - [aniketbhadra2@gmail.com](mailto:aniketbhadra2@gmail.com)
