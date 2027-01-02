# How ClauseChain works

One rule runs through everything: **AI reads and writes language. Plain, tested code does every date,
amount and comparison. A person approves.**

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

[Back to the README](../README.md)
