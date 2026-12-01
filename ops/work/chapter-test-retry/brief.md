# Brief: a retried chapter test reaches a result on the free grading tier

Unit `chapter-test-retry`. Right-sized by the Lead (2026-12-01, `OPERATING_MODEL` section 4). It is a follow-up that keeps an existing promise, with no new product decision.

- **What:** keep `chapter-test-outage` P3 ("When I submit them again within the hour, once grading works, I get a normal result") on Gemini's free tier (15 grading calls a minute).
- **Why:** `chapter-test-outage/test.md` T1 reproduced it. Every Retry grades every answer again, so a test with more than 15 paraphrased answers in the undecided band gives 503 on every Retry, and never gets a result within the hour. The Alpha run uses the free tier, and Gemini billing (Blocker 9) is the founder's.
- **Promise:** **P1.** When grading works, but only part-way each minute, each Retry of the same answers gets closer to a result. Within the hour I get a normal pass or "Not this time", given the same rules as `chapter-test-outage` P1 to P6. Those promises are unchanged.
- **Out of scope:**
  - the app's "no result" screen copy (it needs `apps/mobile`, which is in PR #107);
  - the HTTP cases that wait for #107.
