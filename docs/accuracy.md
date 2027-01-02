# How accurate is ClauseChain?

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

[Back to the README](../README.md)
