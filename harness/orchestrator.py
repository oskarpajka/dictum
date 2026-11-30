#!/usr/bin/env python3
"""Dictum swarm orchestrator: Mistral Vibe agents build modules in parallel worktrees.

Phase "build":     per module, N agents implement it on swarm/<module>/<i>; the harness runs typecheck, lint and tests;
                   2 reviewer agents score passing candidates; the winner goes to candidate/<module>.
Phase "integrate": the integration branch merges every candidate/*; if the full suite fails, N agents try to fix it;
                   the smallest passing fix wins (integration). The pre-fix merge stays at integration-merged.

Safety: a hard EUR budget (admission control with per-call token caps), a STOP file kill switch,
rate-limit backoff, and every call logged to harness/spend.csv. Never touches main and never pushes.
Stdlib only.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import random
import re
import shutil
import signal
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
HARNESS = REPO / "harness"
RUNS = HARNESS / "runs"
SPEND_CSV = HARNESS / "spend.csv"
STATE_JSON = HARNESS / "state.json"
STOP_FILE = REPO / "STOP"
MODULES = json.loads((HARNESS / "modules.json").read_text())
RATE_LIMIT_RE = re.compile(r"\b429\b|rate.?limit|too many requests|capacity exceeded", re.I)
GIT_ENV = {"GIT_AUTHOR_NAME": "Claude", "GIT_AUTHOR_EMAIL": "noreply@anthropic.com",
           "GIT_COMMITTER_NAME": "Claude", "GIT_COMMITTER_EMAIL": "noreply@anthropic.com"}


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def log(msg: str) -> None:
    print(f"[{now()}] {msg}", flush=True)


class Stopped(Exception):
    pass


# --------------------------------------------------------------------------- budget, spend, state

class Ledger:
    """Tracks spend and in-flight reservations. Admission keeps spent + reserved <= budget."""

    def __init__(self, a: argparse.Namespace):
        self.a = a
        self.lock = threading.Lock()
        self.spent = 0.0
        self.reserved: dict[str, float] = {}
        if SPEND_CSV.exists():  # resume: count earlier spend against the same budget
            with SPEND_CSV.open() as f:
                self.spent = sum(float(r["eur"]) for r in csv.DictReader(f))
        else:
            SPEND_CSV.write_text("ts,phase,module,role,agent,input_tokens,cached_tokens,output_tokens,eur,cumulative_eur,outcome,seconds\n")

    def eur(self, inp: int, cached: int, out: int) -> float:
        a = self.a
        return ((inp - cached) * a.price_in + cached * a.price_cached + out * a.price_out) / 1e6

    def admit(self, key: str) -> int | None:
        """Reserve budget for one call and return its token cap.
        Returns 0 when the budget is busy (wait and retry), None when it is truly exhausted."""
        with self.lock:
            free = self.a.budget_eur - self.spent - sum(self.reserved.values())
            if free < self.a.min_call_eur:
                return 0 if self.reserved else None
            # Reserve at a blended price: observed EUR/token (most input is cached) with a 3x safety margin,
            # never below the cached price. The budget check after each call still hard-stops at the limit.
            rate = max(self.a.price_cached, 3 * self.blended()) / 1e6
            cap = int(min(self.a.agent_max_tokens, free / rate))
            self.reserved[key] = cap * rate
            return cap

    def blended(self) -> float:
        """Observed EUR per million tokens (falls back to the input price until there is history)."""
        if not SPEND_CSV.exists():
            return self.a.price_in
        with SPEND_CSV.open() as f:
            rows = list(csv.DictReader(f))
        tok = sum(int(r["input_tokens"]) + int(r["output_tokens"]) for r in rows)
        return sum(float(r["eur"]) for r in rows) / tok * 1e6 if tok > 1_000_000 else self.a.price_in

    def acquire(self, key: str, ctl: "Control") -> int:
        while True:
            ctl.wait_turn()
            cap = self.admit(key)
            if cap is None:
                ctl.stop(f"budget exhausted (EUR {self.spent:.2f} spent)")
                raise Stopped("budget exhausted")
            if cap:
                return cap
            time.sleep(5)

    def settle(self, key: str, row: dict) -> None:
        with self.lock:
            self.reserved.pop(key, None)
            self.spent += row["eur"]
            row["cumulative_eur"] = round(self.spent, 4)
            row["eur"] = round(row["eur"], 4)
            with SPEND_CSV.open("a", newline="") as f:
                csv.writer(f).writerow([row[k] for k in ("ts", "phase", "module", "role", "agent", "input_tokens",
                                                          "cached_tokens", "output_tokens", "eur", "cumulative_eur",
                                                          "outcome", "seconds")])

    def release(self, key: str) -> None:
        with self.lock:
            self.reserved.pop(key, None)


class State:
    def __init__(self, a: argparse.Namespace, ledger: Ledger):
        self.lock = threading.Lock()
        self.ledger = ledger
        old = json.loads(STATE_JSON.read_text()) if STATE_JSON.exists() else {}
        self.d = {"pid": os.getpid(), "started": now(), "phase": "init", "budget_eur": a.budget_eur,
                  "jobs": {}, "winners": old.get("winners", {}), "integration": old.get("integration", {}),
                  "stopped": None, "finished": None}

    def set(self, path: list[str], value) -> None:
        with self.lock:
            d = self.d
            for k in path[:-1]:
                d = d.setdefault(k, {})
            d[path[-1]] = value
            self.flush()

    def flush(self) -> None:
        self.d["spent_eur"] = round(self.ledger.spent, 4)
        self.d["reserved_eur"] = round(sum(self.ledger.reserved.values()), 4)
        self.d["updated"] = now()
        tmp = STATE_JSON.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.d, indent=1))
        tmp.replace(STATE_JSON)


# --------------------------------------------------------------------------- process control

class Control:
    """Kill switch + global rate-limit pause + registry of running processes."""

    def __init__(self):
        self.stop_reason: str | None = None
        self.pause_until = 0.0
        self.backoff = 0
        self.procs: set[subprocess.Popen] = set()
        self.lock = threading.Lock()

    def stop(self, reason: str) -> None:
        with self.lock:
            if self.stop_reason:
                return
            self.stop_reason = reason
            procs = list(self.procs)
        log(f"STOPPING: {reason}. Terminating {len(procs)} running agent(s).")
        for p in procs:
            try:
                os.killpg(p.pid, signal.SIGTERM)  # vibe writes its export on SIGTERM
            except ProcessLookupError:
                pass
        reap_orphans()

    def check(self) -> None:
        if self.stop_reason:
            raise Stopped(self.stop_reason)

    def rate_limited(self) -> None:
        with self.lock:
            self.backoff = min(self.backoff + 1, 6)
            wait = min(300, 15 * 2 ** (self.backoff - 1)) * random.uniform(0.8, 1.2)
            self.pause_until = max(self.pause_until, time.time() + wait)
        log(f"rate limited: pausing new calls for {wait:.0f}s")

    def ok(self) -> None:
        with self.lock:
            self.backoff = max(0, self.backoff - 1)

    def wait_turn(self) -> None:
        while True:
            self.check()
            delay = self.pause_until - time.time()
            if delay <= 0:
                return
            time.sleep(min(delay, 2))

    def watch_stop_file(self) -> None:
        while not self.stop_reason:
            if STOP_FILE.exists():
                self.stop("STOP file present")
            time.sleep(2)


def reap_orphans() -> None:
    """Agents' test runs (xvfb-run, Electron, whisper-cli) start their own sessions and escape killpg.
    Kill anything still running from the worktrees or the agents' whisper/Electron test processes."""
    time.sleep(5)
    for pattern in ("dictum-worktrees", "whisper-cli -m"):
        subprocess.run(["pkill", "-f", pattern], capture_output=True)


# --------------------------------------------------------------------------- git helpers

GIT_LOCK = threading.Lock()


def sh(cmd: list[str], cwd: Path, timeout: int = 600, check: bool = False) -> subprocess.CompletedProcess:
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, errors="replace", timeout=timeout,
                       env={**os.environ, **GIT_ENV, "CI": "1", "FORCE_COLOR": "0"})
    if check and p.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd)} failed: {p.stderr.strip()[:500]}")
    return p


def git(*args: str, cwd: Path = REPO, check: bool = True) -> str:
    return sh(["git", *args], cwd, check=check).stdout.strip()


def make_worktree(wt: Path, branch: str, base: str) -> None:
    with GIT_LOCK:
        if wt.exists():
            git("worktree", "remove", "--force", str(wt), check=False)
            shutil.rmtree(wt, ignore_errors=True)
        git("worktree", "prune")
        git("branch", "-D", branch, check=False)
        git("worktree", "add", "-q", "-b", branch, str(wt), base)
    (wt / "node_modules").symlink_to(REPO / "node_modules")


def drop_worktree(wt: Path) -> None:
    with GIT_LOCK:
        git("worktree", "remove", "--force", str(wt), check=False)


def allowed(path: str, prefixes: list[str]) -> bool:
    return any(path == p.rstrip("/") or path.startswith(p.rstrip("/") + "/") for p in prefixes)


def enforce_scope(wt: Path, prefixes: list[str]) -> list[str]:
    """Reverts every change outside the allowed prefixes. Returns the reverted paths."""
    out = sh(["git", "status", "--porcelain", "-uall", "--no-renames"], wt).stdout
    reverted = []
    for line in out.splitlines():
        path = line[3:].strip().strip('"')
        if path == "node_modules" or allowed(path, prefixes):
            continue
        reverted.append(path)
        if sh(["git", "cat-file", "-e", f"HEAD:{path}"], wt).returncode == 0:
            sh(["git", "checkout", "HEAD", "--", path], wt)
        else:
            (wt / path).unlink(missing_ok=True)
    return reverted


def commit_all(wt: Path, msg: str) -> bool:
    sh(["git", "add", "-A"], wt)
    if sh(["git", "diff", "--cached", "--quiet"], wt).returncode == 0:
        return False
    sh(["git", "commit", "-q", "-m", msg], wt, check=True)
    return True


# --------------------------------------------------------------------------- checks

def run_checks(wt: Path, module: str | None, out: Path) -> dict:
    """typecheck + lint + tests. module=None means the full suite."""
    res: dict = {}
    steps = [
        ("typecheck", ["npx", "tsc", "--noEmit"]),
        ("lint", ["npx", "eslint", *(module_lint(module) if module else ["."])]),
        ("test", ["npx", "vitest", "run", *(module_tests(module) if module else ["tests"]),
                  "--reporter=json", f"--outputFile={out / 'vitest.json'}"]),
    ]
    text = []
    for name, cmd in steps:
        try:
            p = sh(cmd, wt, timeout=900)
            ok, body = p.returncode == 0, (p.stdout + p.stderr)
        except subprocess.TimeoutExpired:
            ok, body = False, "TIMEOUT"
        res[name] = ok
        text.append(f"===== {name}: {'PASS' if ok else 'FAIL'}\n{body[-6000:]}")
    try:
        v = json.loads((out / "vitest.json").read_text())
        res["tests_passed"], res["tests_total"] = v["numPassedTests"], v["numTotalTests"]
    except Exception:
        res["tests_passed"], res["tests_total"] = 0, 0
    res["pass"] = res["typecheck"] and res["lint"] and res["test"] and res["tests_total"] > 0
    (out / "checks.log").write_text("\n".join(text))
    return res


# --------------------------------------------------------------------------- vibe agent

def run_vibe(a, ctl: Control, ledger: Ledger, wt: Path, prompt: str, out: Path,
             phase: str, module: str, role: str, agent: str) -> dict:
    """Runs one headless Vibe agent with retries on rate limits. Returns its export.json (or {})."""
    out.mkdir(parents=True, exist_ok=True)
    (out / "prompt.md").write_text(prompt)
    key = f"{phase}/{module}/{role}/{agent}"
    for attempt in range(6):
        cap = ledger.acquire(key, ctl)
        export_dir = out / f"attempt{attempt}"
        shutil.rmtree(export_dir, ignore_errors=True)
        cmd = ["vibe", "--workdir", str(wt), "--trust", "--auto-approve", "--model", a.model,
               "--prompt-file", str(out / "prompt.md"), "--output", "text", "--output-dir", str(export_dir),
               "--max-turns", str(a.max_turns), "--max-tokens", str(cap), "--time-limit", str(a.agent_time_limit)]
        t0 = time.time()
        with (out / f"vibe{attempt}.log").open("w") as lf:
            p = subprocess.Popen(cmd, stdout=lf, stderr=subprocess.STDOUT, start_new_session=True,
                                 env={**os.environ, "MISTRAL_API_KEY": os.environ.get("MISTRAL_API_KEY", "proxy-injected")})
            with ctl.lock:
                ctl.procs.add(p)
            try:
                p.wait(timeout=a.agent_time_limit + 120)
            except subprocess.TimeoutExpired:
                os.killpg(p.pid, signal.SIGKILL)
                p.wait()
            finally:
                with ctl.lock:
                    ctl.procs.discard(p)
        exp = {}
        try:
            exp = json.loads((export_dir / "export.json").read_text())
        except Exception:
            pass
        u = exp.get("usage") or {}
        inp, cached, outp = u.get("input_tokens", 0), u.get("cached_input_tokens", 0), u.get("output_tokens", 0)
        eur = ledger.eur(inp, cached, outp)
        if not exp and p.returncode != 0:
            # Killed without an export: charge the reservation so the budget can never be undercounted.
            eur = ledger.reserved.get(key, 0.0)
        logtail = (out / f"vibe{attempt}.log").read_text(errors="replace")[-4000:]
        errtext = f"{exp.get('error') or ''} {exp.get('stop_reason') or ''} {logtail if exp.get('outcome') != 'finished' else ''}"
        limited = exp.get("outcome") != "finished" and bool(RATE_LIMIT_RE.search(errtext))
        ledger.settle(key, {"ts": now(), "phase": phase, "module": module, "role": role, "agent": agent,
                            "input_tokens": inp, "cached_tokens": cached, "output_tokens": outp, "eur": eur,
                            "outcome": ("rate_limited" if limited else exp.get("outcome") or f"exit{p.returncode}"),
                            "seconds": round(time.time() - t0)})
        if ledger.spent >= a.budget_eur:
            ctl.stop(f"budget reached (EUR {ledger.spent:.2f})")
        if limited and not ctl.stop_reason:
            ctl.rate_limited()
            continue
        ctl.ok()
        exp["_stdout"] = logtail
        return exp
    return {}


# --------------------------------------------------------------------------- reviewers (direct API)

def chat(a, ctl: Control, ledger: Ledger, prompt: str, module: str, role: str) -> str:
    """One reviewer = one headless Vibe run in an empty scratch dir (the key's credit is Vibe-only)."""
    out = RUNS / module / role
    ws = Path(a.worktrees) / "review" / module / role  # outside the repo: reviewers see only the prompt
    shutil.rmtree(out, ignore_errors=True)
    shutil.rmtree(ws, ignore_errors=True)
    ws.mkdir(parents=True)
    a2 = argparse.Namespace(**{**vars(a), "model": a.review_model, "max_turns": 3, "agent_time_limit": 600})
    exp = run_vibe(a2, ctl, ledger, ws, prompt, out, "build", module, role, "-")
    return exp.get("_stdout", "")


def candidate_source(branch: str, base: str, prefixes: list[str]) -> tuple[str, int]:
    binary = (".png", ".ico", ".icns", ".jpg", ".wav", ".bin")
    files = [f for f in git("diff", "--name-only", f"{base}...{branch}").splitlines()
             if allowed(f, prefixes) and not f.endswith(binary)]
    parts, loc = [], 0
    for f in sorted(files):
        src = git("show", f"{branch}:{f}", check=False)
        loc += sum(1 for l in src.splitlines() if l.strip())
        parts.append(f"--- {f}\n{src}")
    return "\n\n".join(parts)[:60000], loc


def review(a, ctl, ledger, state, module: str, passing: list[dict]) -> str:
    prefixes = module_prefixes(module)
    srcs = {c["branch"]: candidate_source(c["branch"], a.base, prefixes) for c in passing}
    totals = {b: 0.0 for b in srcs}
    contract = "\n\n".join((REPO / c).read_text() for c in module_contracts(module) if (REPO / c).exists())
    for r in range(a.reviewers):
        order = list(srcs)
        random.Random(r * 7919 + len(module)).shuffle(order)  # different order per reviewer to cut position bias
        labels = {f"C{i + 1}": b for i, b in enumerate(order)}
        listing = "\n\n".join(f"########## Candidate {lab}\n{srcs[b][0]}" for lab, b in labels.items())
        prompt = (f"You review implementations of the `{module}` module of Dictum, a local push-to-talk dictation app.\n"
                  f"All candidates already pass typecheck, lint and the same test suite. Judge only READABILITY "
                  f"(naming, structure, clarity) and SIMPLICITY (least machinery for the contract, no over-engineering).\n\n"
                  f"Contract:\n```ts\n{contract}\n```\n\n{listing}\n\n"
                  f'Reply with JSON only: {{"scores": {{"C1": {{"readability": 1-10, "simplicity": 1-10}}, ...}}}} '
                  f"covering every candidate.")
        try:
            text = chat(a, ctl, ledger, prompt + "\nDo not use any tools; answer directly.", module, f"reviewer{r + 1}")
            # Decode only the first JSON object: reviewers sometimes add text (or more JSON) after it.
            start = text.find('{"scores"')
            if start < 0:
                start = text.find("{")
            scores = json.JSONDecoder().raw_decode(text[start:])[0]["scores"] if start >= 0 else {}
        except Stopped:
            raise
        except Exception as e:
            log(f"[{module}] reviewer {r + 1} failed: {e}")
            scores = {}
        for lab, b in labels.items():
            s = scores.get(lab) or {}
            try:
                totals[b] += float(s.get("readability", 0)) + float(s.get("simplicity", 0))
            except (TypeError, ValueError):
                pass
    for c in passing:
        c["review_score"], c["loc"] = totals[c["branch"]], srcs[c["branch"]][1]
    best = max(passing, key=lambda c: (c["review_score"], -c["loc"]))
    return best["branch"]


# --------------------------------------------------------------------------- phase 1/2: build

def module_prefixes(module: str) -> list[str]:
    spec = MODULES[module]
    if "paths" in spec:
        return [p.rstrip("/") + "/" for p in spec["paths"]]
    return [f"src/modules/{module}/", *[p + "/" for p in spec.get("extraPaths", [])]]


def module_contracts(module: str) -> list[str]:
    return MODULES[module].get("contract", [f"src/contracts/{module}.ts", "src/contracts/common.ts"])


def module_tests(module: str) -> list[str]:
    return [f"tests/{module}.test.ts", *(f"tests/{t}" for t in MODULES[module].get("keepTests", []))]


def module_lint(module: str) -> list[str]:
    return MODULES[module].get("lint", [f"src/modules/{module}"])


def build_prompt(module: str) -> str:
    spec = MODULES[module]
    paths = module_prefixes(module)
    contracts = "\n".join(f"- {c}" for c in module_contracts(module))
    lint = " ".join(module_lint(module))
    if "exports" in spec:
        job = (f"Replace the stub in src/modules/{module}/index.ts with a real implementation. It must export: "
               f"{', '.join(spec['exports'])}.\nYou may add more files inside src/modules/{module}/.")
    else:
        job = spec["job"]
    if module == "tray-settings":
        job += ("\nAlso create renderer/settings.html: a plain, accessible settings form (no external resources) with inputs "
                "whose ids are hotkey, language, model, injectMethod, trimSilence, launchAtLogin.")
    imports = spec.get("imports", "Do NOT import from other modules in src/modules/. Import types only from src/contracts/ (with the .js extension).")
    deps = spec.get("deps", "Use only the Node standard library.")
    return f"""You are implementing ONE part of Dictum, an open-source, fully local push-to-talk dictation app.

Part: `{module}`

Read these files first (plus anything they import):
- SPEC.md
{contracts}
- {', '.join(module_tests(module))}  (these define "done"; where the contract docs and the tests disagree, the tests win)

Your job: {job}
Hard rules:
- Only create or modify files under: {', '.join(paths)}. Everything else (contracts, tests, configs, package.json) is frozen; changes there are reverted automatically.
- Do NOT install packages or run npm install. {deps} node_modules is already present.
- {imports}
- No `any`, no console.* in TypeScript (process.stderr.write is fine for the shell), files at most 400 lines. Do not commit; the harness does.

Iterate until all three commands pass, then stop:
  npx tsc --noEmit
  npx eslint {lint}
  npx vitest run {' '.join(module_tests(module))}

Write simple, readable code: a reviewer picks the most readable and simplest passing implementation among several.
"""


def build_candidate(a, ctl, ledger, state, module: str, i: int) -> dict:
    branch = f"swarm/{module}/{i}"
    wt = Path(a.worktrees) / f"{module}-{i}"
    out = RUNS / module / str(i)
    res = {"branch": branch, "status": "running"}
    state.set(["jobs", module, str(i)], {"status": "running", "since": now()})
    try:
        ctl.check()
        make_worktree(wt, branch, a.base)
        keep = {f"{module}.test.ts", *MODULES[module].get("keepTests", [])}
        for t in (wt / "tests").glob("*.test.ts"):  # isolation: the agent sees only its own tests (plus keepTests)
            if t.name not in keep:
                t.unlink()
        shutil.rmtree(wt / "harness", ignore_errors=True)
        exp = run_vibe(a, ctl, ledger, wt, build_prompt(module), out, "build", module, "builder", str(i))
        reverted = enforce_scope(wt, module_prefixes(module))
        chk = run_checks(wt, module, out)
        committed = commit_all(wt, f"swarm({module}): candidate {i}")
        res.update(chk, status="pass" if chk["pass"] and committed else "fail",
                   outcome=exp.get("outcome"), reverted=reverted, committed=committed)
    except Stopped as e:
        res.update(status="stopped", error=str(e))
    except Exception as e:
        res.update(status="error", error=f"{type(e).__name__}: {e}")
    finally:
        drop_worktree(wt)
    (out / "result.json").parent.mkdir(parents=True, exist_ok=True)
    (out / "result.json").write_text(json.dumps(res, indent=1))
    state.set(["jobs", module, str(i)], {k: res.get(k) for k in ("status", "tests_passed", "tests_total", "error")})
    log(f"[{module} #{i}] {res['status']} tests {res.get('tests_passed', 0)}/{res.get('tests_total', 0)}"
        f" | spent EUR {ledger.spent:.2f}")
    return res


def phase_build(a, ctl, ledger, state, modules: list[str]) -> None:
    state.set(["phase"], "build")
    results: dict[str, list[dict]] = {m: [] for m in modules}
    with ThreadPoolExecutor(a.concurrency) as pool, ThreadPoolExecutor(4) as rpool:
        futs = {pool.submit(build_candidate, a, ctl, ledger, state, m, i): m
                for i in range(1, a.n + 1) for m in modules}  # round-robin: every module progresses early
        rfuts = []
        for f in as_completed(futs):
            m = futs[f]
            results[m].append(f.result())
            if len(results[m]) == a.n:
                rfuts.append(rpool.submit(pick_winner, a, ctl, ledger, state, m, results[m]))
        for f in rfuts:
            f.result()


def pick_winner(a, ctl, ledger, state, module: str, results: list[dict]) -> None:
    passing = [r for r in results if r["status"] == "pass"]
    if not passing:
        state.set(["winners", module], {"branch": None, "passing": 0})
        log(f"[{module}] NO passing candidate")
        return
    try:
        best = passing[0]["branch"] if len(passing) == 1 else review(a, ctl, ledger, state, module, passing)
    except Stopped:
        best = max(passing, key=lambda c: -candidate_source(c["branch"], a.base, module_prefixes(module))[1])["branch"]
    with GIT_LOCK:
        git("branch", "-f", f"candidate/{module}", best)
    scores = {c["branch"]: c.get("review_score") for c in passing}
    state.set(["winners", module], {"branch": best, "passing": len(passing), "scores": scores})
    log(f"[{module}] winner {best} ({len(passing)} passing) -> candidate/{module}")


# --------------------------------------------------------------------------- phase 3: integrate

def fix_prompt(failures: str) -> str:
    return f"""You are fixing the integration of Dictum, an open-source, fully local push-to-talk dictation app.
Every module was implemented separately against its contract (see SPEC.md, src/contracts/*.ts, tests/*.test.ts).
Now they are merged and the full suite fails. Make it pass.

Rules:
- Change only files under src/modules/ and renderer/. Contracts, tests, configs and package.json are frozen; changes there are reverted.
- No new dependencies. Smallest correct change wins; a reviewer prefers minimal diffs.
- Do not commit.

Iterate until all pass:
  npx tsc --noEmit
  npx eslint .
  npx vitest run tests

Current failures (truncated):
{failures[-12000:]}
"""


def phase_integrate(a, ctl, ledger, state, modules: list[str]) -> None:
    state.set(["phase"], "integrate")
    wt = Path(a.worktrees) / "integration"
    make_worktree(wt, "integration-merged", a.base)
    merged, missing = [], []
    for m in modules:  # only this run's modules; earlier waves are already in the base
        b = f"candidate/{m}"
        if git("rev-parse", "--verify", "-q", b, check=False):
            p = sh(["git", "merge", "--no-ff", "--no-edit", "-m", f"integrate {m}", b], wt)
            if p.returncode != 0:
                sh(["git", "merge", "--abort"], wt)
                missing.append(f"{m} (conflict)")
            else:
                merged.append(m)
        else:
            missing.append(m)
    out = RUNS / "integration" / "merged"
    out.mkdir(parents=True, exist_ok=True)
    chk = run_checks(wt, None, out)
    drop_worktree(wt)
    with GIT_LOCK:
        git("branch", "-f", "integration", "integration-merged")
    info = {"merged": merged, "missing": missing, "merged_checks": chk, "winner": None}
    state.set(["integration"], info)
    log(f"[integration] merged {len(merged)} modules, missing {missing}; full suite pass={chk['pass']} "
        f"tests {chk['tests_passed']}/{chk['tests_total']}")
    if chk["pass"]:
        info["winner"] = "integration-merged (no fix needed)"
        state.set(["integration"], info)
        return
    failures = (out / "checks.log").read_text()

    def attempt(i: int) -> dict:
        branch, wt_i, o = f"swarm/integration/{i}", Path(a.worktrees) / f"integration-{i}", RUNS / "integration" / str(i)
        r = {"branch": branch, "status": "running"}
        state.set(["jobs", "integration", str(i)], {"status": "running", "since": now()})
        try:
            make_worktree(wt_i, branch, "integration-merged")
            shutil.rmtree(wt_i / "harness", ignore_errors=True)
            run_vibe(a, ctl, ledger, wt_i, fix_prompt(failures), o, "integrate", "integration", "fixer", str(i))
            r["reverted"] = enforce_scope(wt_i, ["src/modules/", "renderer/"])
            r.update(run_checks(wt_i, None, o))
            commit_all(wt_i, f"swarm(integration): fix attempt {i}")
            stat = git("diff", "--shortstat", f"integration-merged..{branch}")
            r["diff_lines"] = sum(int(x) for x in re.findall(r"(\d+) (?:insertion|deletion)", stat))
            r["status"] = "pass" if r["pass"] else "fail"
        except Stopped as e:
            r.update(status="stopped", error=str(e))
        except Exception as e:
            r.update(status="error", error=f"{type(e).__name__}: {e}")
        finally:
            drop_worktree(wt_i)
        state.set(["jobs", "integration", str(i)], {k: r.get(k) for k in ("status", "tests_passed", "tests_total", "diff_lines", "error")})
        log(f"[integration #{i}] {r['status']} tests {r.get('tests_passed', 0)}/{r.get('tests_total', 0)} diff {r.get('diff_lines')}")
        return r

    with ThreadPoolExecutor(min(a.concurrency, a.integ_n)) as pool:
        rs = list(pool.map(attempt, range(1, a.integ_n + 1)))
    passing = [r for r in rs if r["status"] == "pass"]
    if passing:
        best = min(passing, key=lambda r: r["diff_lines"])
        with GIT_LOCK:
            git("branch", "-f", "integration", best["branch"])
        info["winner"] = best["branch"]
    else:
        tried = [r for r in rs if r.get("tests_total")]
        if tried:
            best = max(tried, key=lambda r: (r["tests_passed"], -r.get("diff_lines", 0)))
            with GIT_LOCK:
                git("branch", "-f", "integration-best-effort", best["branch"])
            info["winner"] = f"none passing; best effort -> integration-best-effort ({best['branch']})"
    state.set(["integration"], info)
    log(f"[integration] result: {info['winner']}")


# --------------------------------------------------------------------------- main

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--phase", choices=["build", "review", "integrate", "all"], default="all",
                    help="review = re-pick winners from saved results without rebuilding")
    ap.add_argument("--modules", default=",".join(MODULES), help="comma-separated (build phase)")
    ap.add_argument("--n", type=int, default=8, help="builder agents per module")
    ap.add_argument("--integ-n", type=int, default=5, help="integration fixer agents")
    ap.add_argument("--reviewers", type=int, default=2)
    ap.add_argument("--concurrency", type=int, default=10, help="parallel agents (max 40)")
    ap.add_argument("--budget-eur", type=float, default=92.5)
    ap.add_argument("--model", default="zai-glm-5-3")
    ap.add_argument("--review-model", default="zai-glm-5-3")
    # EUR per million tokens. Defaults = published USD prices for GLM 5.3 on Mistral, read as EUR (conservative).
    ap.add_argument("--price-in", type=float, default=1.40)
    ap.add_argument("--price-cached", type=float, default=0.14)
    ap.add_argument("--price-out", type=float, default=4.40)
    ap.add_argument("--min-call-eur", type=float, default=0.5, help="do not start a call with less budget free than this")
    ap.add_argument("--agent-max-tokens", type=int, default=5_000_000, help="per-agent cap (prompt+completion)")
    ap.add_argument("--max-turns", type=int, default=80)
    ap.add_argument("--agent-time-limit", type=int, default=1500, help="seconds per agent")
    ap.add_argument("--base", default=None, help="base branch (default: current branch)")
    ap.add_argument("--worktrees", default=str(REPO.parent / "dictum-worktrees"))
    a = ap.parse_args()
    a.concurrency = max(1, min(40, a.concurrency))
    a.base = a.base or git("rev-parse", "--abbrev-ref", "HEAD")
    if a.base in ("main", "master"):
        raise SystemExit("refusing to use main/master as base: the swarm must never commit there")
    if git("status", "--porcelain", "--untracked-files=no"):
        raise SystemExit("commit your changes first: worktrees branch from the committed base")
    modules = [m.strip() for m in a.modules.split(",") if m.strip()]
    for m in modules:
        if m not in MODULES:
            raise SystemExit(f"unknown module {m}")
    if STOP_FILE.exists():
        raise SystemExit("STOP file present; delete it to run")
    RUNS.mkdir(parents=True, exist_ok=True)
    Path(a.worktrees).mkdir(parents=True, exist_ok=True)

    ledger = Ledger(a)
    state = State(a, ledger)
    ctl = Control()
    threading.Thread(target=ctl.watch_stop_file, daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: ctl.stop("SIGTERM"))
    log(f"base={a.base} phase={a.phase} modules={modules} n={a.n} concurrency={a.concurrency} "
        f"budget=EUR {a.budget_eur} (already spent {ledger.spent:.2f})")
    try:
        if a.phase in ("build", "all"):
            phase_build(a, ctl, ledger, state, modules)
        if a.phase == "review":
            state.set(["phase"], "review")
            for m in modules:
                rs = [json.loads(f.read_text()) for f in sorted((RUNS / m).glob("*/result.json"))]
                pick_winner(a, ctl, ledger, state, m, rs)
        if a.phase in ("review", "integrate", "all") and not ctl.stop_reason:
            phase_integrate(a, ctl, ledger, state, modules)
    except Stopped:
        pass
    finally:
        reap_orphans()
        git("worktree", "prune", check=False)
        state.set(["stopped"], ctl.stop_reason)
        state.set(["finished"], now())
        state.set(["phase"], "done" if not ctl.stop_reason else "stopped")
        log(f"done. spent EUR {ledger.spent:.2f}. stop_reason={ctl.stop_reason}")


if __name__ == "__main__":
    main()
