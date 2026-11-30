# Swarm harness

```bash
# test run: one module, 2 agents
python3 harness/orchestrator.py --phase build --modules vad --n 2 --concurrency 2
# full run (build 11 modules x 8 agents, review, then integrate with 5 fixers)
nohup python3 harness/orchestrator.py --n 8 --concurrency 10 --budget-eur 92.5 > harness/orchestrator.log 2>&1 &
python3 harness/status.py          # progress
touch STOP                         # kill switch: terminates all agents cleanly
```

Branches: `swarm/<module>/<i>` (every candidate), `candidate/<module>` (review winner), `integration-merged` (all winners merged),
`integration` (merged + best fix). It never touches `main` and never pushes.
Per-call token usage and EUR cost go to `harness/spend.csv`; earlier rows count against the budget when it resumes.
Agent transcripts, prompts and check output are in `harness/runs/<module>/<i>/`.
Prices are flags (`--price-in/--price-cached/--price-out`, EUR per million tokens).
