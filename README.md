# ScriptRunner

A Node.js and TypeScript command-line tool for running operational scripts against Firebase projects, starting with maintaining Firestore documents and collections.

**Status: work in progress, built and documented in public.**

## Background

As a full-stack developer and Technical Lead, I built an internal Node.js tool to standardise recurring Firestore data operations across several applications. It became part of the team's workflow: one common structure for operational scripts instead of a standalone utility for every task.

ScriptRunner is my personal rebuild of that idea. It's an independent portfolio and learning project, not the original internal tool.

## The problem

As applications grow, developers often need to change data outside the application's normal interface, for example to:

- seed development and test databases
- run controlled data transformations
- validate records and investigate inconsistencies
- repeat maintenance operations safely

Writing a separate script for each of these leads to duplicated configuration, inconsistent execution and avoidable risk, such as running against the wrong database. ScriptRunner puts these responsibilities in one reusable runner.

## Objectives

- One consistent interface for running operational scripts.
- Keep Firebase initialisation and configuration out of the scripts themselves.
- Develop locally against the Firestore emulator by default.
- Make accidentally targeting a live database hard.
- Make every operation easy to understand, verify and re-run.

## Current implementation

**The runner**

- TypeScript with ECMAScript modules.
- Command-line flags with Node.js `util.parseArgs` (`--script`, `--project`, `--help`).
- Scripts loaded by name at runtime, with dependencies injected through a shared script context.
- Firestore emulator support, with target detection and validation before connecting.
- Live mode needs an explicit project ID, and uses a service account key file or falls back to Application Default Credentials.

**Seeding (`seedEvents`)**

- Validates the whole input file before writing anything: the file must be a JSON array, every row an object, every field the right type, and every document ID valid under Firestore's ID rules. All problems are reported together, with row numbers.
- Generates a document ID for rows that don't have one and writes it back to the file, so running the seed again overwrites the same documents instead of creating duplicates.
- Writes the file back through a temporary file and a rename, so a crash can't leave it half-written.
- Writes to Firestore in batches of 500 (Firestore's batch limit) and logs which record ranges were committed.

## Architecture

```mermaid
flowchart TD
    A[CLI arguments] --> B[Target detection]
    B --> C[Environment and project validation]
    C --> D[Display selected target]
    D --> E[Firebase initialisation]
    E --> F[Firestore instance]
    F --> G[Script context]
    G --> H[Load selected script]
    H --> I[Execute operation]
```

The runner owns configuration, Firebase initialisation and execution. Each script receives what it needs through the script context, so operational logic stays separate from connection and execution concerns.

## Technology stack

| Technology | Purpose |
|---|---|
| Node.js | Runtime and CLI execution |
| TypeScript | Type safety and script contracts |
| Firebase Admin SDK | Firestore access |
| Firebase CLI | Local emulator |
| tsx | Running TypeScript during development |

## Getting started

### Prerequisites

- Node.js 22 or later, and npm.
- Java 21 or later (required by the Firebase CLI's emulators).

```bash
git clone https://github.com/zvdas/script-runner.git
cd script-runner
npm ci
```

### Run against the local emulator

Start the Firestore emulator:

```bash
npm run emulators
```

In a second terminal, run the default script (lists collections):

```bash
npm run dev:emu
```

Seed the sample `events` collection:

```bash
npm run dev:emu -- -s seedEvents
```

The emulator UI at http://127.0.0.1:4000/firestore shows the result. Emulator data is cleared when the emulator stops.

### Seeding data

`seedEvents` reads `data/current/events.json`. Each row needs `ename`, `edate` (an ISO date string), `evenue`, `etype` (`physical` or `virtual`) and `edescription`. `docId` is optional: if it's missing, one is generated and saved back to the file.

### Help and build

```bash
npm run dev -- --help
npm run build
```

## Safety

Firebase Admin SDK operations can read and change anything the credentials allow, so the runner errs on the side of refusing.

- Emulator mode only accepts `demo-` project IDs; live mode rejects them.
- Live mode requires an explicit `--project`.
- The selected target is printed before connecting.
- If any row in the input file is invalid, nothing is written.
- Not safe to run concurrently against the same data file: two runs could generate different IDs for the same rows.

Never commit service account keys or show them in screenshots, recordings or logs. Use the emulator and sample data for development; this project isn't recommended for production databases yet.

## Roadmap

- [x] CLI and TypeScript foundation
- [x] Firestore emulator support
- [x] Environment and project guards
- [x] Dynamic script loading
- [x] Repeatable collection seeding with validation
- [ ] Seed a whole dataset folder, with `--dry-run` and `--reset` (emulator only)
- [ ] Credential validation before scripts run
- [ ] Automated tests against the emulator
- [ ] v0.1.0 release

## Built in public

I write the code; Claude acts as mentor and team lead, and ChatGPT/Codex review the pull requests. The goal is to be able to build, debug and defend every decision myself.

[JOURNEY.md](JOURNEY.md) records the process: assumptions, mistakes, debugging, decisions and lessons, written as **Assumed → Actual → Rule**. There's also an article on the first sprint: [The safe target should be the default](https://medium.com/@zvdas/the-safe-target-should-be-the-default-lessons-from-a-5-day-cli-rebuild-a2275c5d4bac).

## Current limitations

- Under active development; no automated tests yet.
- Live credential handling needs further hardening.
- Cloud Storage operations are deferred.
- Data transformation and recovery scripts are not built yet.

## Author

Judeson Brian Rodriguez

- Portfolio: [zvdas.com](https://zvdas.com)
- GitHub: [github.com/zvdas](https://github.com/zvdas)
- LinkedIn: [linkedin.com/in/zvdas](https://www.linkedin.com/in/zvdas)

## License

ISC
