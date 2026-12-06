# Documentation

Start with [`CLAUDE.md`](../CLAUDE.md) (stack, commands, rules that must survive any change),
then the file for the job at hand. If a doc and the code disagree, the code wins: fix the doc in
the same change.

## The files

| File                                                        | What it covers                                                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)                          | How the parts fit: server layers, client structure, Firestore model, realtime |
| [API.md](API.md)                                            | Every route: who may call it, its service, error format, rules for new routes |
| [STORAGE.md](STORAGE.md)                                    | Files and folders, managed folders, storage areas, every limit and allowance  |
| [miniapps/](miniapps/README.md)                             | The miniapp platform: layers, permissions, kernel and system apps, recipes    |
| [DOCUMENTS_API.md](DOCUMENTS_API.md)                        | Using Documents from the browser, a server feature, a miniapp or outside      |
| [`client/miniapps/README.md`](../client/miniapps/README.md) | Building a miniapp: rules, manifest, toolkit, checklist                       |
| [FEATURES.md](FEATURES.md)                                  | What exists, where its code is, known gaps                                    |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)                        | Tokens, type, layout, components, the look to keep                            |
| [DECISIONS.md](DECISIONS.md)                                | Numbered decisions and constraints, with reasons                              |
| [DEVELOPMENT.md](DEVELOPMENT.md)                            | Setup, env vars, tests, QA, deploy                                            |
| [`README.md`](../README.md)                                 | The owner's overview and deploy walk-through                                  |

## Which to read for what

| You are about to...                                   | Read                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| add or change a route, or a service                   | API.md, ARCHITECTURE.md (server), DECISIONS.md                            |
| touch uploads, files, folders or storage limits       | STORAGE.md, API.md (Documents)                                            |
| build or change a miniapp                             | `client/miniapps/README.md`, then miniapps/RECIPES.md                     |
| give miniapps something new (data, files, a place)    | miniapps/README.md (rule 1), miniapps/PERMISSIONS.md: ask the owner first |
| change the miniapps screen or an app's window         | miniapps/KERNEL.md (kernel apps in `client/kernel/`)                      |
| store files for a feature, or use Documents elsewhere | DOCUMENTS_API.md, STORAGE.md                                              |
| change permissions or roles                           | `server/src/permissions.ts`, API.md, miniapps/PERMISSIONS.md              |
| change how something looks                            | DESIGN_SYSTEM.md (and don't restyle what wasn't asked)                    |
| touch the vault or locked entries                     | DECISIONS.md 25, 27-29, ARCHITECTURE.md                                   |
| run, test or deploy                                   | DEVELOPMENT.md                                                            |

## Ground rules, in short

- The browser talks only to `/api`; only `server/src/data/` talks to Firebase.
- Authorization is decided only in `server/src/permissions.ts`.
- Miniapps reach the site only through the toolkit, and the server only through routes behind a
  miniapp permission. Missing a permission or a route? Tell the owner; don't work around it.
- Files go through `documentService.uploadDocument` (managed folders, allowances).
- Vault plaintext never leaves the browser.
- Ask before: architecture changes, destructive data changes, big dependencies, deploy config.
