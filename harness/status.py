#!/usr/bin/env python3
"""Progress of the swarm: python3 harness/status.py"""
import csv
import json
import os
from collections import Counter
from pathlib import Path

H = Path(__file__).resolve().parent
st = json.loads((H / "state.json").read_text()) if (H / "state.json").exists() else {}
if not st:
    raise SystemExit("no run yet (harness/state.json missing)")
try:
    os.kill(st["pid"], 0)
    alive = "running"
except OSError:
    alive = "not running"
calls = list(csv.DictReader((H / "spend.csv").open())) if (H / "spend.csv").exists() else []
print(f"orchestrator pid {st['pid']} ({alive}) | phase {st['phase']} | updated {st.get('updated')}")
print(f"spent EUR {st.get('spent_eur', 0):.2f} / {st['budget_eur']}  (in-flight reserved {st.get('reserved_eur', 0):.2f}) | {len(calls)} calls logged")
if st.get("stopped"):
    print(f"STOPPED: {st['stopped']}")
print(f"\n{'module':16} {'running':>7} {'pass':>5} {'fail':>5} {'other':>5}  winner")
for mod, jobs in st.get("jobs", {}).items():
    c = Counter(j.get("status") for j in jobs.values())
    w = (st.get("winners", {}).get(mod) or {}).get("branch") or ""
    print(f"{mod:16} {c['running']:>7} {c['pass']:>5} {c['fail']:>5} {sum(c.values()) - c['running'] - c['pass'] - c['fail']:>5}  {w}")
if st.get("integration"):
    i = st["integration"]
    print(f"\nintegration: merged {len(i.get('merged', []))}, missing {i.get('missing')}, winner {i.get('winner')}")
log = H / "orchestrator.log"
if log.exists():
    print("\n--- last log lines ---")
    print("\n".join(log.read_text().splitlines()[-8:]))
