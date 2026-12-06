# Miniapps: permissions

Every permission a miniapp can hold, how it is granted (Review), allowed (the owner, through
Settings) and checked (the server, again on every call), and how to add one. Kernel apps hold
all of them without any of this ([KERNEL.md](KERNEL.md)).

## Tiers and the table

Four tiers, decided in `permissions.ts`. Each permission is granted per app in Review, and only
what was granted works. Above the normal tier, the owner must also say yes on their account
(below).

**The kernel tier is for system apps only** (decision 56). A miniapp that isn't a system app
can't ask for a kernel permission at all: the site refuses its manifest when it loads
(`registry.ts`), Review can't publish it (`mayRequest`), and should a catalog entry say
otherwise anyway, every check ignores it (`miniappMay`: the gateway, consent, a trial run). The
kernel permissions are exactly the `kernel.*` ones; a server test keeps it so. Kernel apps hold
every permission without review (`kernelAppMay`).

| Permission              | Tier               | Allows                                                                             | Server check                                      | Toolkit                             |
| ----------------------- | ------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------- |
| `app.storage`           | normal             | Its own JSON data                                                                  | `miniappService` data routes                      | `useAppData`                        |
| `app.widget`            | normal             | A widget on Home and on the screen                                                 | `setInstall` (`onHome`)                           | host draws `Widget` only if granted |
| `app.badge`             | normal             | A red badge on its icon                                                            | (host only)                                       | `badge()` in the manifest           |
| `app.liveIcon`          | normal             | An icon that follows its data                                                      | (host only)                                       | `liveIcon()` in the manifest        |
| `app.fullScreen`        | normal             | No title bar; colouring the status bar                                             | (host only)                                       | `fullScreen`, `useStatusBarColor`   |
| `app.notify`            | normal             | Short messages (toasts)                                                            | (host only)                                       | `useToast`                          |
| `app.internet`          | normal             | HTTPS requests to the hosts its manifest lists, approved in Review, via the server | gateway `internet` (hosts from the catalog)       | `useInternet`                       |
| `app.files`             | sensitive          | Files of its own in Documents / AppData / <id>, limited                            | gateway `files`                                   | `useAppFiles`                       |
| `account.profile`       | sensitive          | The owner's display name and since when                                            | gateway `profile`                                 | `useAccountProfile`                 |
| `documents.read`        | sensitive          | Only the folders and files the owner picked for it, read only                      | gateway `documents`                               | `useDocuments` (`pick`, `list`)     |
| `system.apps`           | system             | Which miniapps exist, their status and grants                                      | gateway `apps`                                    | `useMiniappList`                    |
| `system.usage.miniapps` | system             | Time in the miniapps area, by app and part                                         | gateway `usage/miniapps`                          | `useMiniappUsage`                   |
| `system.storage`        | system             | What miniapps keep: each app's data and files, the limits                          | gateway `storage`                                 | `useStorageInfo`                    |
| `system.wallpaper`      | system             | Set the screen's wallpaper; keep up to 15 pictures for it                          | gateway `wallpaper`                               | `useWallpaper`                      |
| `kernel.appData`        | kernel             | Read and replace any app's data                                                    | gateway `data/:otherId`                           | `useKernel`                         |
| `kernel.apps`           | kernel             | Other apps on the screen or off, their widget on Home; delete their data and files | gateway `apps/:otherId`                           | `useAppManager`                     |
| `kernel.permissions`    | kernel             | Other apps' answers (consent) and what each may read                               | gateway `apps/:otherId/permissions`, `/documents` | `usePermissionManager`              |
| `documents.all`         | sensitive, special | Every own Documents file, read only (never managed ones, never the vault)          | gateway `documents`                               | `useDocuments`                      |

"Host only" permissions decide what the host draws; they hold nothing on the server.

`system.storage` never reaches outside miniapps: it counts the apps' folders and saved data only
(`miniappFileService.usageByApp`), never the owner's own files or entry attachments. Documents
shows those itself.

## The internet: listed hosts, through the server

Like Android's `INTERNET`, a normal permission (no consent asked), but narrower: an app reaches
only the hosts it lists in its manifest (`hosts`, public DNS names, at most 10), shown with the
permission in Review and approved with it (stored as the catalog entry's `hosts`, only while
`app.internet` is granted). A host it didn't have approved makes it an update (back to Review); the
server refuses any other host meanwhile (403 `MINIAPP_HOST`).

- The frame still has no network: `useInternet().request(url, init)` goes over the bridge to
  `POST gateway/internet`, and the server makes the request (`webRequest` in
  `server/src/lib/webRequest.ts`).
- HTTPS on the usual port only, no credentials in the address, no redirects followed, no cookies
  or site headers sent (an app can't set `Cookie`, `Host`, `Origin`, `X-Forwarded-*`...), 10
  seconds and 1 MB at most, text answers. Every address a host resolves to is checked as it
  connects: nothing private, loopback, link-local or reserved is ever reached.
- An app's keys for a service are its own business: it keeps them in its data and sends them as
  headers (the Crypto app's CoinMarketCap key). Nothing the site holds is ever added.
- Never in a reviewer's trial run, never for a kernel app (no host approved for one). Nothing is
  kept on the server: answers aren't cached there, so an app caches in its own data.

## Documents: picked, or all files

As on a phone (picked photos, or the special "all files access"), never "the whole storage" by
default:

- `documents.read` reads only what the owner picked for that app in Settings: folders (with
  everything inside, now and later) and single files, at most 100 together. Stored per install,
  `users/{uid}/miniapps/{appId}.documentScope` (`{ folders, files }`), set through
  `kernel.permissions` (`PUT gateway/apps/:otherId/documents`); picking anything allows
  `documents.read`, a no or taking the app off the screen forgets the picks. The app's top level
  is what was picked; the path stops at the picked folder; anything else answers 404 like a
  missing id (`documentAccess` in `miniappGatewayService`).
- `documents.all` (sensitive tier, `special`) reads every own file. Settings shows a warning with
  what it can do, and Allow is enabled only after a 10-second wait (`SpecialDialog`).
- Both are read only and never reach managed folders (entries, miniapps) or anything inside
  them, nor the vault. A reviewer's trial run reads nothing picked.

## The owner's consent

Like a phone's runtime permissions. A permission works for an app only when:

1. review granted it (`miniappMay`), and
2. it is `normal`, or the app is a system app, or the owner said yes on their account
   (`miniappAllowed` in `permissions.ts`; the server checks it in `requireAllowed` for every
   gateway call, the client in `grantsOf`).

Answers are stored per install, `users/{uid}/miniapps/{appId}.consent`
(`{ "<permission>": "granted" | "denied" }`), and cleared when the app is taken off the screen. A
permission with no answer was never asked (403 `MINIAPP_CONSENT`, like a no).

**Only an app answers, and it is Settings.** The site never sets an answer itself (there is no
host route for it): answers are given through `kernel.permissions`
(`PUT gateway/apps/:otherId/permissions`, `{ consent: { "<permission>": true | false } }`; only
for an app on the screen, only what review granted above the normal tier, never a system app,
never the caller itself). Settings is a system app holding it.

**Asking is opening Settings**, as a phone's system shows its permission screen:
`SettingsLayer` opens the Settings app full screen on top of the asking app, which stays mounted
underneath, with `opened` = `ask:<appId>:<p1>+<p2>` (or `pick:<appId>` to choose files). Settings
shows a switch per permission (off unless already allowed; required ones marked "Needed to
work"); `documents.read` opens the picker; `special` ones warn with a 10-second countdown. Done
saves the switches (anything left off is a no) and closes (`useMiniapp().close`); Not now or Back
closes without answering. The request resolves with whether everything asked is allowed now.
Without Settings published (and granted `kernel.permissions`) nothing can be asked: the request
resolves false with a note.

When the owner is asked, from the app's manifest:

| Manifest                   | Asked                                                    | Saying no                         |
| -------------------------- | -------------------------------------------------------- | --------------------------------- |
| (normal tier)              | never: comes with the app                                | -                                 |
| `required: [...]`          | when the app is opened, before it runs, "Needed to work" | leaves the app; asked again       |
| anything else above normal | on the same page, when it is first opened                | the app runs without it           |
| `askWhenUsed: [...]`       | when a feature first uses it                             | the feature says it isn't allowed |

- At launch (`FrameHost`, `launchAsk`, before the frame is made): whenever a required one isn't allowed or another
  launch one has no answer. Closing with a required one still off goes back to the screen.
- When used: every toolkit hook that needs a permission review granted but the owner hasn't
  allowed asks by itself, once per opening of the app (`autoAsk`), even after an earlier no;
  `useAskPermission()(p | p[])` asks from a tap every time. `useDocuments().pick()` opens the
  picker.
- Every request goes to the permission controller (`client/kernel/permission-controller/`, the
  queue in `framework/requests.ts`), which shows Settings on top for one at a time. Two requests
  at once wait in line; the same request twice gets one page. The app's frame asks; the site
  decides whether it may ask at all (`askable` in `FrameHost.tsx`); only Settings answers.
- Answers can be changed any time in Settings' App info (switches, the documents picker). The
  Store page only shows them, with "Manage in Settings".
- A widget of an app with questions left shows "Open <name> to finish setting it up" (`FrameHost`).
- System apps hold what review granted, unasked (they come with the site, as a phone's own apps
  do); trial runs in Review use the reviewer's ticks.

## Adding a capability

Only after the owner agreed ([README.md](README.md), rule 1). The step-by-step checklist is also
in [RECIPES.md](RECIPES.md). Then, in one change:

1. `shared/types.d.ts`: add it to `MiniappPermission` (and any response type).
2. `server/src/permissions.ts`: an entry in `PERMISSIONS` (tier, label, description).
3. A service function behind `allow(ctx, caller, '<permission>', write?)` and a gateway route
   with zod validation in `miniapps.routes.ts`.
4. A toolkit hook in `sdk/gateway.ts` that checks the permission with `useNeed` (which also
   asks the owner once per opening) and says `denied` without it; export it from `sdk/index.ts`; add it to `NEEDS` in `review/inspect.ts` so Review flags
   an app that uses it without asking.
5. Tests in `server/test/` (granted, not granted, not installed, not allowed by the owner,
   preview). Decide with the owner whether apps should ask for it at launch or when used.
6. Docs: the table above, [../API.md](../API.md), the toolkit and permission tables in
   `client/miniapps/README.md`.
7. An app that wants it declares it with a reason and raises its `version`; it goes back to
   Review.
