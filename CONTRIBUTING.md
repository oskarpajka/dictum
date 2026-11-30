# Contributing

Thanks for helping with Dictum. The short version: read the spec, match the conventions, and make `npm run typecheck`, `npm run lint` and `npm test` pass before you open a PR.

## Dev setup

You need Node.js (with npm); to build the whisper.cpp sidecar on Linux or macOS you also need Git, cmake and a C++ compiler.

```bash
git clone https://github.com/commonbranch/dictum.git
cd dictum
npm ci
npm run build            # compiles TypeScript to dist/
node scripts/fetch-whisper.mjs   # fetch or build the whisper-cli sidecar binary
npm start                # builds, then launches the Electron app
```

To develop without fetching the binary, point the `DICTUM_WHISPER_BIN` environment variable at an existing `whisper-cli`.

## Definition of done

A change is done when all three of these pass:

```bash
npx tsc --noEmit         # typecheck, whole project
npx eslint <files you touched>
npx vitest run tests/<module>.test.ts   # and the full suite: npm test
```

Behavior is defined by the module contract plus its tests; when the two disagree, the tests win. Every module in `src/modules/` has a matching test file in `tests/`.

## Conventions

These come from [SPEC.md](SPEC.md) and apply to all code:

- TypeScript, strict mode, ESM with NodeNext module resolution.
- Relative imports use the `.js` extension, e.g. `import type { X } from '../contracts/x.js'`.
- No `any`, no `console.*` in TypeScript code, files at most 400 lines.
- Small, readable, boring code; prefer pure functions; comment non-obvious decisions only.
- No global mutable state; every factory returns an independent instance.
- Never log or persist transcribed text or audio.
- No new dependencies: the Node standard library, Electron, and uiohook-napi are all you get.

## How to add a module

1. Write the contract first: `src/contracts/<module>.ts` — the interface the module implements, plus a short doc comment per member. Add the module to `harness/modules.json` if the harness should build it.
2. Write the test: `tests/<module>.test.ts`. The tests, together with the contract, define the behavior; anything OS-specific comes in through injected adapter interfaces so the tests run in plain Node on any OS.
3. Implement `src/modules/<module>/index.ts`, exporting exactly what the contract lists. Import only from `src/contracts/` — never from another module.
4. Wire it into the shell: `src/shell/app.ts` imports the real implementation and builds the real adapters. Modules never wire themselves.
5. Make the three checks above pass, and document the module in [docs/architecture.md](docs/architecture.md).

## Docs changes

Docs live in `README.md`, `CONTRIBUTING.md` and `docs/`. Keep them plain, friendly and accurate: read the code before you describe it, do not invent features, and leave no placeholders. Relative links must point at files that exist.
