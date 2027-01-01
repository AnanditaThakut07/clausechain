# ClauseChain

**Before you promise it, check you can keep it.**

ClauseChain will check a new customer contract against your existing vendor contracts before you
sign it, so you do not promise something your vendors do not back up. Built for the Product Space
Agentic AI Hackathon 2027, Problem Statement 4.

## What works today

- Add vendor and customer contracts as PDF or Word files
- Read each contract next to its original pages
- Load five fictional sample contracts
- Keep a history of every contract added or deleted

Reading key terms with AI, source checking and the cross-contract checks come next.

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

Open http://localhost:5173. Without `DATABASE_URL`, data is stored in a local SQLite file.

Run the tests with `pytest` inside `backend`.

## Limits

- It supports decisions and does not give legal advice.
- There are no user accounts. Each browser gets a random private workspace id, so this is a demo and
  not a place for confidential contracts.
- Scanned PDFs without a text layer are not supported.
- All sample companies and contracts are fictional.
