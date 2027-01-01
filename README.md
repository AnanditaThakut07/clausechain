# ClauseChain

**Before you promise it, check you can keep it.**

ClauseChain checks a new customer contract against your existing vendor contracts before you
sign it, so you do not promise something your vendors do not back up. Built for the Product Space
Agentic AI Hackathon 2027, Problem Statement 4.

**Live demo:** https://clausechain.vercel.app

## What works today

- Ask "Can I sign this?" and an agent compares uptime, breach notice, payment, exit notice and
  liability with the vendors behind the service, and shows each gap in rupees with a fix
- Let the agent write safer wording for every gap, approve or edit each clause, and get one ready email
  for each company to ask
- Read each contract in one sentence, with links to the clauses it came from
- Drop in the version the other company sent back and see every change, old to new. Changes you asked
  for and changes nobody mentioned are kept apart, and you see how many gaps are left if you accept
- Ask a question in your own words and get a short answer with the sentences that prove it
- Open on a front page where scrolling runs one vendor outage and shows what it costs, with no server
  needed to display it
- Add vendor and customer contracts as PDF or Word files, or load five fictional samples
- See every contract on a living map, play a vendor outage, and watch which customer promises snap,
  when, and what you would owe and could claim back
- Trace any verdict in an evidence graph, from the exact contract words through each check to the result
- Find 16 key terms, such as dates, fees, uptime, credits, notice periods and liability limits
- Click a term to see the exact words behind it highlighted in the original contract
- Send anything unproven to a person, with the reason
- List the terms a contract does not mention
- List what you must do and what the other company must do
- See every start, notice deadline, renewal and end date on one timeline
- Get alerts 30 days before a notice deadline, mark what you decided, and export every date to your
  calendar with reminders at 30, 14, 7 and 1 days
- Confirm, correct or remove anything the contract did not prove, in one queue
- Turn a real outage into an exact credit claim, with the last day to send it and a ready email
- See everything that waits for your yes in one list. Nothing is used or sent before you approve it
- Keep a sealed history of every step, showing whether you, the AI or code did it, and download it

## How accurate is it?

Measured on 50 real commercial contracts that companies filed with the US SEC. They come from
[CUAD v1](https://github.com/TheAtticusProject/cuad) by The Atticus Project (CC BY 4.0), where lawyers
marked the sentences that hold each answer.

**Precision:** of the 192 facts shown as proven, 180 matched the lawyers (94%).

**Coverage:** the lawyers had marked 182 answers.

| Question | Marked by lawyers | Answered | Shown to a person as unsure | Missed |
|---|---|---|---|---|
| Who signed it | 50 | 48 | 0 | 2 |
| When it starts | 35 | 24 | 7 | 4 |
| When it ends | 38 | 22 | 11 | 5 |
| How it renews | 15 | 10 | 1 | 4 |
| Liability limit | 22 | 0 | 17 | 5 |
| Notice to stop renewal | 9 | 9 | 0 | 0 |
| Notice to leave early | 13 | 9 | 3 | 1 |
| **Total** | **182** | **122** | **39** | **21** |

"Matched" means the fact came from a sentence the lawyers marked for that question, and the value is
written there. 3 of the 276 facts the AI returned had a quote that was not in the contract. The checks
caught them and sent them to a person.

How the test was kept fair:

- The reader was improved on 15 other contracts (`practice`). The rules were committed before the
  50 test contracts were read, and were not changed after the score was known.
- Contracts were picked at random with a fixed seed, from those of about 1 to 20 pages.
- The AI's answers are saved in `evaluation/answers`, so anyone can score them again.

What it does not show: the contracts are American and mostly from 1996 to 2020. CUAD does not mark
fees, uptime or service credits, so those are not measured here. Most liability limits have no fixed
amount, which is why they go to a person.

```bash
python evaluation/accuracy.py score test --details
```

## How a term is checked

1. Gemini reads the contract and returns each term with a quote. Groq is the backup.
2. Plain code looks for that quote in the contract, word for word.
3. Plain code checks that the number, date, currency or name appears inside the quote.
4. If either check fails, or the contract gives two different values, a person must check it.

If no AI service can be reached, a basic reader finds common wording and the screen says so. Each
file's AI answer is saved, so the same contract is never sent twice.

If the AI does not mention when the contract ends, how to leave early or the liability limit, plain
search looks for that sentence and hands it to you. It never reads a value from it.

## What the agent does

1. The AI reads what you promise and suggests which vendors that service depends on.
2. It stops. You confirm or change the list.
3. The AI chooses which comparisons to run. If a term is missing, it reads that contract again.
4. Plain code does every comparison and every rupee amount, using only proven terms.
5. The AI writes a short summary. If it contains a number the checks did not produce, a plain one
   replaces it.

The agent cannot finish early: if it stops or cannot be reached, code runs the checks that are left.
A missing or unproven term is shown as not settled, never as safe.

## How a gap gets fixed

1. Plain code works out the value that would close the gap.
2. The AI chooses which company to ask, says why, and rewrites the clause. It may only give that company
   a true reason, and may not name your other company.
3. Plain code checks the new clause the way it checks a contract: it must state the new value, must not
   state the old one and may not add any other number. Wording that fails goes back to the AI once, and
   is then replaced by a standard clause.
4. You switch company, edit or approve. Your own edits go through the same check.
5. Approved clauses become one email per company. ClauseChain never sends it. You do.
6. The gap closes only when you record that they agreed.

## How versions and questions are checked

- **Versions:** plain code splits both files into sentences and finds every one that differs, so a
  quiet change cannot hide. Code also decides which values changed and whether that is better or worse
  for you. The AI only says in plain words what other changed wording means.
- **Questions:** the AI must copy a full sentence from a contract for what it says. Code looks up each
  sentence, and compares every number and date in the answer with them. If a number does not match, the
  answer is not shown. Deadlines, credits and gaps are worked out by code and given to the AI as facts.
- **Advice:** ClauseChain does not say whether to sign. It shows what the contracts say.

## How an outage becomes a claim

1. Paste the vendor's message. The AI finds when the outage started and ended, and code accepts a date
   or a time only if it is written in that message. You can also type the times.
2. Code adds up the outages of that calendar month, without counting any minute twice, and compares them
   with the uptime the vendor promised.
3. If the promise was broken, code works out the credit and the last day to claim it. That day joins
   your other deadlines. The email quotes the vendor's own clauses.
4. You approve the email, then send it yourself. ClauseChain never sends anything.

The same page shows which of your own customers had a running contract that month and what you owe them.

## How the audit log is sealed

Each entry stores a fingerprint of its own content and of the entry before it. If an entry is edited, or
removed from the middle, the fingerprints no longer match and the log shows where. Removing the newest
entries cannot be seen this way, and someone with full access to the database could seal it again.

## How the contract map works

The AI suggests which vendors each service stops without, and a person confirms. Plain code then works
out how many minutes of downtime each uptime promise allows in a 30-day month, and the credits due once
an outage passes each limit. Amounts in different currencies are listed and never converted.

## Run it locally

Needs Python 3.13 and Node 22.

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Without `DATABASE_URL`, data is stored in a local SQLite file. Set
`GEMINI_API_KEY` or `GROQ_API_KEY` to read with AI. See `.env.example` for every setting.

Run the tests with `pytest` inside `backend`.

## Limits

- It supports decisions and does not give legal advice.
- There are no user accounts. Each browser gets a random private workspace id, so this is a demo and
  not a place for confidential contracts.
- Scanned PDFs without a text layer are not supported.
- With AI on, contract text is sent to Google or Groq. Do not use real confidential contracts on a
  free AI plan.
- A matching quote proves that the words are in the contract, not that they were understood correctly.
- All sample companies and contracts are fictional.
