<div align="center">

# ClauseChain

### Before you promise it, check you can keep it.

ClauseChain reads your customer contracts and your vendor contracts together,<br/>
finds the promises you cannot keep, and helps you fix them before you sign.

[![Live app](https://img.shields.io/badge/live%20app-clausechain.vercel.app-ff5f6d?style=for-the-badge&labelColor=0b1117)](https://clausechain.vercel.app)
[![API docs](https://img.shields.io/badge/API-OpenAPI%20docs-ffb05c?style=for-the-badge&labelColor=0b1117)](https://clausechain-api.onrender.com/docs)
[![Accuracy](https://img.shields.io/badge/tested%20on-50%20real%20contracts-3fcf9f?style=for-the-badge&labelColor=0b1117)](docs/accuracy.md)

[![CI](https://github.com/AnanditaThakut07/clausechain/actions/workflows/ci.yml/badge.svg)](https://github.com/AnanditaThakut07/clausechain/actions/workflows/ci.yml)
![Python 3.13](https://img.shields.io/badge/python-3.13-3776ab)
![FastAPI](https://img.shields.io/badge/FastAPI-009688)
![React](https://img.shields.io/badge/React%20%2B%20Vite-20232a)
![Tests](https://img.shields.io/badge/tests-217%20passing-5fd47a)
![Samples](https://img.shields.io/badge/sample%20companies-fictional-8f8f8f)

**Product Space Agentic AI Hackathon '27 · Problem Statement 4: Contract Review and Obligation Tracking**<br/>
Built by Anandita Thakur

[Live app](https://clausechain.vercel.app) ·
[API](https://clausechain-api.onrender.com/docs) ·
[How it works](docs/how-it-works.md) ·
[Accuracy test](docs/accuracy.md)

<!-- VIDEO: when the demo video is ready, add · [Demo video](LINK) to the line above -->

<a href="https://clausechain.vercel.app"><img src="docs/screens/front.jpg" alt="ClauseChain front page: a rope between the 99.5% your vendor promises you and the 99.9% you promise your customer" width="100%"/></a>

</div>

<br/>

<table>
<tr>
<td align="center" width="25%"><h2>180 / 192</h2>facts shown as proven<br/>matched the lawyers (<b>94%</b>)</td>
<td align="center" width="25%"><h2>50</h2>real contracts in the test,<br/>never used to build it</td>
<td align="center" width="25%"><h2>3 of 3</h2>invented quotes<br/>were caught by code</td>
<td align="center" width="25%"><h2>0</h2>emails sent<br/>without you</td>
</tr>
</table>

<p align="center"><sub>Measured on contracts that lawyers had already marked by hand. It also missed 21 of 182 answers, which is shown openly: <a href="docs/accuracy.md">docs/accuracy.md</a>.</sub></p>

> [!NOTE]
> The API runs on a free server that sleeps when idle. A scheduled ping keeps it awake, but if it has slept, the first
> visit can take up to a minute. No account is needed, and every sample company is fictional.

---

## Contents

- [The problem](#the-problem)
- [What ClauseChain does](#what-clausechain-does)
- [Try it in two minutes](#try-it-in-two-minutes)
- [Every requirement, and where it lives](#every-requirement-and-where-it-lives)
- [Beyond the brief](#beyond-the-brief)
- [The app](#the-app)
- [Architecture](#architecture)
- [How accurate is it?](#how-accurate-is-it)
- [Run it locally](#run-it-locally)
- [API](#api)
- [Repository layout](#repository-layout)
- [Tech stack](#tech-stack)
- [Honest notes](#honest-notes)

## The problem

A customer asks for **99.9%** uptime, and you sign. Your hosting vendor only promised you **99.5%**.

| In one 30-day month | Allowed downtime |
|---|---:|
| What you promised your customer | 43 minutes |
| What your vendor promised you | 3 hours 36 minutes |
| **The gap, which you pay for** | **2 hours 53 minutes** |

Each contract looks fine alone. The danger is **between** them, so reading one contract at a time never shows it.
The same gap hides in payment days, breach notices, exit notices and liability limits. You usually find it on the day
your vendor goes down.

## What ClauseChain does

1. **Reads every contract** and ties each fact to the exact sentence that proves it. What it cannot prove goes to a
   person.
2. **Checks a new contract before you sign.** An agent compares what you promise with what your vendors promise you,
   and shows each gap, in rupees where the contract allows it.
3. **Writes the fix.** AI writes the smallest change that closes the gap, code checks it, and you approve it.
4. **Plays the bad day.** Take a vendor down on a live map and watch which promises snap, and what you would owe.
5. **Gets your money back.** Paste the vendor's outage message and get the amount, the last day to ask, and the email.
6. **Catches quiet changes.** When a contract comes back, every changed sentence is shown, and the ones nobody
   mentioned come first.
7. **Watches the dates** and warns you 30 days before a notice deadline.

## Try it in two minutes

1. Open the **[live app](https://clausechain.vercel.app)** and scroll to watch one vendor outage break a promise.
2. Press **Try it with sample contracts**, then **Show me**. Kadi, a link in the chain, shows you around by tying a
   red string to the next button to press.
3. Follow the string: see a promise and its proof, check it, and approve better wording.
4. Press **Play the outage**. In this story you owe ₹2,00,000 and your vendor pays you ₹20,000.
5. Open the customer's reply. They agreed to your change, and also raised your penalty from 10% to 25% without
   saying so.

Got lost? Press **Show me around** in the menu and Kadi comes back.

## Every requirement, and where it lives

| Problem Statement 4 asks for | In the app | Code |
|---|---|---|
| **Upload contracts** | Contracts, **Add contract** (PDF or Word) | [`parsing.py`](backend/app/parsing.py), [`documents.py`](backend/app/documents.py) |
| **Parties, dates, renewal, payment, termination, services** | Contracts, **Key facts** (16 kinds of term) | [`ai.py`](backend/app/ai.py), [`terms.py`](backend/app/terms.py) |
| **Obligations of each party** | Contracts, **Who does what** | [`reading.py`](backend/app/reading.py) |
| **A source for every insight** | Click any fact and a string runs to its exact words | [`quotes.py`](backend/app/quotes.py), [`Viewer.tsx`](frontend/src/Viewer.tsx) |
| **Short summary** | The sentence at the top of each contract, with its clauses | [`reading.py`](backend/app/reading.py) |
| **Questions in plain language** | **Ask** | [`questions.py`](backend/app/questions.py) |
| **Compare versions** | Contracts, **What changed** | [`versions.py`](backend/app/versions.py) |
| **Timeline, renewals, deadlines and alerts** | **Deadlines**, with calendar export | [`timeline.py`](backend/app/timeline.py) |
| **Flag clauses for human review** | **To check** | [`review.py`](backend/app/review.py), [`approvals.py`](backend/app/approvals.py) |

## Beyond the brief

| What it adds | Why it matters | Code |
|---|---|---|
| **Can I keep it?** | Finds the risk between contracts, which no single contract shows | [`agent.py`](backend/app/agent.py), [`compare.py`](backend/app/compare.py) |
| **Better wording** | A gap is only useful if you can fix it. Every new clause is checked by code | [`redraft.py`](backend/app/redraft.py) |
| **Outage map** | Shows who is hit, when, and what it costs | [`network.py`](backend/app/network.py) |
| **Claim it back** | Credits expire if nobody asks in time | [`claims.py`](backend/app/claims.py) |
| **A second look** | If the AI skips an important subject, plain search finds the sentence | [`second_look.py`](backend/app/second_look.py) |
| **Sealed audit log** | Shows whether you, the AI or code did each step, and whether it was edited | [`audit.py`](backend/app/audit.py) |
| **Kadi, the guide** | Anyone can learn the app in a minute without reading a manual | [`Tour.tsx`](frontend/src/Tour.tsx) |

## The app

<p align="center"><img src="docs/screens/outage.jpg" alt="Kadi points at the outage result: you owe ₹2,00,000 and your vendor pays you ₹20,000" width="100%"/><br/>
<b>What if a vendor fails?</b> Three promises break. Kadi, the guide, ties the string to what matters.</p>

| | |
|---|---|
| <img src="docs/screens/contract.jpg" alt="A red string runs from the 99.9% uptime fact to the sentence in the contract that proves it"/> | <img src="docs/screens/evidence.jpg" alt="Evidence graph lighting up one route from the contract words to the verdict"/> |
| **What was promised?** Click a fact and a string runs to the words that prove it. | **Evidence graph.** Follow any verdict from the contract's words, through each check, to the result. |
| <img src="docs/screens/check.jpg" alt="Five gaps to fix, with 99.9% promised against 99.5% received drawn to scale"/> | <img src="docs/screens/changes.jpg" alt="The credit quietly raised from 10% to 25%, marked worse for you"/> |
| **Can I keep it?** Five gaps, drawn to scale, with new wording ready for your yes. | **What changed?** The penalty went from 10% to 25%. Old words are crossed out and new ones marked. |
| <img src="docs/screens/ask.jpg" alt="An answer about breach notices with the sentence from each contract"/> | <img src="docs/screens/claim.jpg" alt="A ₹20,000 claim with the days left and a ready email"/> |
| **Ask.** One question across all contracts, answered with the sentences that prove it. | **Claim it back.** The amount, the last day to ask, and an email that quotes the vendor's own clauses. |
| <img src="docs/screens/deadlines.jpg" alt="Every contract on one timeline with the last day to act in red"/> | <img src="docs/screens/audit.jpg" alt="Audit log showing what you, the AI and code each did"/> |
| **What is coming up?** Every contract on one timeline. A red dot is your last day to act. | **Audit log.** Who did each step: you, the AI or code. Every entry is sealed to the one before it. |

## Architecture

### System

```mermaid
flowchart LR
  user([You]) --> web
  subgraph Vercel["Vercel"]
    web["React app<br/>front page, app, Kadi"]
  end
  subgraph Render["Render · Docker · FastAPI"]
    api["REST API"]
    read["Reader<br/>and second look"]
    agent["Agent<br/>plans the checks"]
    code["Plain code<br/>quotes, dates, money, comparisons"]
    api --> read --> code
    api --> agent --> code
  end
  subgraph Models["AI services"]
    gem["Gemini"]
    groq["Groq<br/>backup"]
  end
  web -- "/api" --> api
  read -.-> gem
  agent -.-> gem
  read -. "if Gemini is busy" .-> groq
  code --> db[("Postgres<br/>contracts and sealed log")]
```

### From a contract to a decision

```mermaid
flowchart LR
  F[PDF or Word] --> R[AI reads]
  R --> C{Code checks<br/>quote, number, date}
  C -- proven --> P[Proven facts]
  C -- not proven --> H[To check<br/>a person decides]
  H --> P
  P --> G[Gaps and wording]
  P --> O[Outage and claims]
  P --> D[Deadlines and alerts]
  P --> Q[Questions and versions]
  G & O & Q --> Y{You approve}
  Y --> L[(Sealed audit log)]
```

### One check, end to end

```mermaid
sequenceDiagram
  autonumber
  participant Y as You
  participant A as Agent (AI)
  participant C as Plain code
  Y->>A: Can I keep what I promise Meridian Retail?
  A-->>Y: These vendors look involved. Right?
  Y->>A: Yes, run the checks
  A->>C: Compare uptime, payment, notice, liability
  C-->>A: 5 gaps, each with its proof
  A-->>Y: A short summary, its numbers checked by code
  Y->>A: Write better wording
  A->>C: New clauses
  C-->>Y: Only clauses that pass the checks
  Y->>Y: Edit, approve and send it yourself
```

### Design choices that matter

- **AI reads and writes. Code decides the numbers.** A wrong date or amount is worse than none, so no date, sum or
  comparison is left to a language model.
- **No proof, no fact.** A term counts as proven only if its quote is in the contract, word for word, and the value is
  inside that quote.
- **Missing is never safe.** A term that is absent or unproven is shown as not settled.
- **The agent cannot skip a check.** If it stops early or the AI is down, code runs the checks that are left.
- **You send everything.** ClauseChain prepares emails. It has no way to send them.

Full detail: **[docs/how-it-works.md](docs/how-it-works.md)**.

## How accurate is it?

Tested on 50 real commercial contracts from [CUAD v1](https://github.com/TheAtticusProject/cuad) (The Atticus Project,
CC BY 4.0), where lawyers marked the sentences that hold each answer.

| | Result |
|---|---:|
| Facts shown as proven that matched the lawyers | **180 of 192 (94%)** |
| Answers found and proven | 122 of 182 |
| Shown to a person as unsure | 39 of 182 |
| Missed | 21 of 182 |

The rules were committed before the 50 contracts were read, and were not changed after the score was known. Results
for each question, how the test was kept fair, and what it does not show: **[docs/accuracy.md](docs/accuracy.md)**.

## Run it locally

Needs Python 3.13 and Node 22.

```bash
git clone https://github.com/AnanditaThakut07/clausechain.git && cd clausechain/backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload      # API on http://localhost:8000
```

In a second terminal:

```bash
cd clausechain/frontend
npm install
npm run dev                        # app on http://localhost:5173
```

It works without any key, using a basic reader that the screen labels as such. Set `GEMINI_API_KEY` or `GROQ_API_KEY`
to read with AI. Data goes to a local SQLite file unless `DATABASE_URL` is set. Every setting is in
[.env.example](.env.example).

```bash
cd backend && pytest                                   # 217 tests, no network
python evaluation/accuracy.py score test --details     # from the main folder: score the saved answers again
```

## API

Interactive docs: **<https://clausechain-api.onrender.com/docs>**. Every path below starts with
`/api/workspaces/{workspace}`, a random id that each browser makes for itself.

| Method | Path | What it does |
|---|---|---|
| `POST` | `/documents` | Add a contract |
| `POST` | `/documents/{id}/read` | Read it and check every fact |
| `POST` | `/documents/{id}/check` | Start "Can I keep it?" and suggest vendors |
| `POST` | `/checks/{id}/run` | Run the checks with the vendors you confirmed |
| `POST` | `/checks/{id}/fixes` | Write safer wording for each gap |
| `GET` | `/map` | Who depends on whom, and what an outage costs |
| `POST` | `/documents/{id}/notice` | Find the times in a vendor's outage message |
| `POST` | `/documents/{id}/claims` | Work out the credit and the last day to ask |
| `POST` | `/documents/{id}/version` | Compare the version they sent back |
| `POST` | `/questions` | Ask across all your contracts |
| `GET` | `/timeline`, `/timeline.ics` | Every date, and a calendar file |
| `GET` | `/review`, `/approvals` | What waits for a person |
| `GET` | `/audit`, `/audit.csv` | The sealed log |

## Repository layout

```
clausechain/
├── backend/
│   ├── app/
│   │   ├── main.py             the HTTP API
│   │   ├── parsing.py          PDF and Word to text and page images
│   │   ├── ai.py, reading.py   ask the AI to read, then check every answer
│   │   ├── quotes.py           is the quote really there, and does it hold the value?
│   │   ├── second_look.py      search for subjects the AI skipped
│   │   ├── agent.py            the agent that plans and runs the checks
│   │   ├── compare.py          the five comparisons, in plain code
│   │   ├── redraft.py          safer wording and the email that asks for it
│   │   ├── network.py          the outage map
│   │   ├── claims.py           credit claims
│   │   ├── versions.py         what changed between two versions
│   │   ├── questions.py        answers with proof
│   │   ├── timeline.py         dates, alerts and the calendar file
│   │   └── audit.py            the sealed log
│   └── tests/                  217 tests, no network
├── frontend/src/               React app: one file per screen, plus the rope, the strings and Kadi
├── evaluation/                 the accuracy test and the AI's saved answers
├── samples/                    five fictional contracts, and the script that makes them
├── docs/                       how it works, accuracy, screenshots
├── .github/workflows/          tests on every push, and the ping that keeps the demo awake
├── Dockerfile, render.yaml     the hosted API
└── .env.example                every setting, explained
```

## Tech stack

| Layer | Tools |
|---|---|
| App | React 19, TypeScript, Vite. Every rope, string and graph is hand-written on canvas and SVG |
| API | Python 3.13, FastAPI, Pydantic, SQLAlchemy |
| AI | Gemini Flash-Lite for reading, writing and planning. GPT-OSS 120B on Groq as backup for reading and writing |
| Files | pypdfium2, python-docx, Pillow |
| Data | Postgres when hosted, SQLite locally |
| Hosting | Vercel (app), Render (API and database), GitHub Actions (tests and keep-awake) |
| Tests | pytest, Ruff |

## Honest notes

- **It is not legal advice.** ClauseChain shows what the contracts say. It never tells you to sign or not.
- **It is a demo, not a place for confidential contracts.** There are no user accounts, and contract text is sent to
  Google or Groq. Use the samples or public contracts.
- **It cannot read scanned PDFs** that have no text layer.
- **A matching quote proves the words are there**, not that they were understood correctly.
- **The test contracts are American and mostly from 1996 to 2020.** Fees, uptime and credits were not marked by the
  lawyers, so those are not measured.
- **The seal shows edits, not everything.** Removing the newest entries cannot be seen, and someone with full access
  to the database could seal it again.
- **AI replies are kept for a week** and reused for the exact same request, so the free plan lasts longer. Set
  `KEEP_AI_REPLIES=no` to turn this off.

---

<div align="center">
Built by Anandita Thakur for the Product Space Agentic AI Hackathon '27 · Problem Statement 4
</div>
