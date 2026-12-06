# Miniapps: the platform

How miniapps are isolated from the site, what they may reach, and how that is enforced. This is
the owner's side (host, server, review). **Building an app** is a different job with its own
recipe: [`client/miniapps/README.md`](../client/miniapps/README.md) (rules, toolkit, manifest,
checklist).

## The one rule for any session

A miniapp reaches the site only through its toolkit (`@miniapp/sdk`), and the toolkit reaches the
server only through routes behind a miniapp permission. **If what an app needs isn't there (no
toolkit hook, no permission, no gateway route), stop and tell the owner.** Say what is missing
and propose it (permission name, tier, what it allows, the route, the hook), then wait for an
answer. Never work around it: no importing `client/src` from a miniapp, no `fetch`, no reading
the site's state, no new route outside the gateway, no granting permissions in code, no
"temporary" exceptions to lint. The owner decides and may describe how they imagine it.

## Where the code is

| Part                          | Where                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| The apps                      | `client/miniapps/<id>/` (manifest `index.ts`, `App.tsx`, optional `Widget.tsx`)              |
| Finding apps at build time    | `client/src/features/miniapp-host/registry.ts` (`import.meta.glob`)                          |
| Toolkit                       | `client/src/features/miniapp-host/sdk/` (alias `@miniapp/sdk`; `index.ts` lists exports)     |
| Running an app                | `Runtime.tsx` (context: grants, trial, `go`, `opened`, `ask`, `close`), `Frame.tsx`          |
| The screen (launcher)         | `MiniappsPage.tsx`, `layout.ts` (tiles; Review's icon), `FolderView.tsx`                     |
| Status and grants             | `access.ts` (`statusOf`, `grantsOf`, `launchAsk`, `askKindOf`, `needsReview`); `enabledApps` |
| Asking the owner              | `SettingsLayer.tsx` (Settings opened on top for a request), started by `Runtime.tsx`         |
| Store, Wallpaper, Settings    | system miniapps: `client/miniapps/store`, `wallpaper`, `settings` (`AskPage.tsx`)            |
| Review                        | `review/ReviewListPage.tsx`, `review/ReviewAppPage.tsx`, `review/inspect.ts` (code report)   |
| Server: install, data, screen | `services/miniappService.ts`, `data/miniappRepo.ts`                                          |
| Server: review and catalog    | `services/miniappReviewService.ts`, `data/miniappCatalogRepo.ts`                             |
| Server: gateway               | `services/miniappGatewayService.ts`                                                          |
| Server: files                 | `services/miniappFileService.ts` (see [STORAGE.md](STORAGE.md))                              |
| Permissions and tiers         | `server/src/permissions.ts` (`PERMISSIONS`, `MINIAPP_TIERS`, `miniappMay`, `grantable`)      |
| Routes                        | `server/src/routes/miniapps.routes.ts` (all listed in [API.md](API.md))                      |
| Lint isolation                | `client/eslint.config.js` (miniapps import only react, lucide-react, the toolkit, own files) |

## Isolation

- Apps live in the site's own page (no sandbox): decision 34. What holds them in:
  1. lint: imports limited to `react`, `lucide-react`, `@miniapp/sdk` and the app's own files;
     no `fetch`, storage, cookies, `eval`, `window.open`; `client/src` never imports a miniapp;
  2. the toolkit: each hook checks the app's grants and does nothing without them;
  3. the server: every route an app can reach checks its permission again;
  4. Review: the owner reads the code report and the source before granting anything.
- An app stores one JSON value (`users/{uid}/miniapps/{appId}`) and, with `app.files`, files in
  its own managed folder. It never sees another app's data or any of the owner's content, except
  through a permission made for that.
- An app never does anything outside itself by its own code: whatever reaches beyond it is a
  kernel API (a gateway route behind a permission) that the app calls through the toolkit. The
  Store, Wallpaper and Settings are miniapps like any other (system apps), with their own
  permissions (decision 46).
- `review` is the host's own page, not a miniapp: the gate that judges apps stays outside them.
  That id can't be used by an app and is refused as a gateway caller. The launcher (the miniapps
  screen) is the host's too: arranging icons, opening apps.

## Lifecycle

1. An app is a folder in the build. Its manifest declares `version`, `category`, `author` and
   every permission with a reason.
2. Until a reviewer decides, it isn't in the Store (status `waiting`). Review is Store → Review,
   for `miniapps:review` (admin and superadmin).
3. Publishing stores a catalog entry (`miniappCatalog/{appId}`, global: decision 33) with the
   granted permissions, the manifest snapshot and a fingerprint of the source.
4. A new `version`, or one asking for more, goes back to Review; the approved version keeps
   running with its old grants meanwhile (status `update`).
5. Taking an app out hides it everywhere and keeps its data and place.
6. Installed (on the screen) or not is per account (`PUT /api/miniapps/apps/:appId`).
7. On first opening, Settings asks the owner for what it asks above the normal tier (see "The
   owner's consent"). Taking it off the screen forgets those answers and what was picked.

## Permissions

Four tiers, decided in `permissions.ts`. Each permission is granted per app in Review, and only
what was granted works. Above the normal tier, the owner must also say yes on their account
(below).

| Permission              | Tier            | Allows                                                                             | Server check                                      | Toolkit                             |
| ----------------------- | --------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------- |
| `app.storage`           | normal          | Its own JSON data                                                                  | `miniappService` data routes                      | `useAppData`                        |
| `app.widget`            | normal          | A widget on Home and on the screen                                                 | `setInstall` (`onHome`)                           | host draws `Widget` only if granted |
| `app.badge`             | normal          | A red badge on its icon                                                            | (host only)                                       | `badge()` in the manifest           |
| `app.liveIcon`          | normal          | An icon that follows its data                                                      | (host only)                                       | `liveIcon()` in the manifest        |
| `app.fullScreen`        | normal          | No title bar; colouring the status bar                                             | (host only)                                       | `fullScreen`, `useStatusBarColor`   |
| `app.notify`            | normal          | Short messages (toasts)                                                            | (host only)                                       | `useToast`                          |
| `app.files`             | sensitive       | Files of its own in Documents / Miniapps / <id>, limited                           | gateway `files`                                   | `useAppFiles`                       |
| `account.profile`       | sensitive       | The owner's display name and since when                                            | gateway `profile`                                 | `useAccountProfile`                 |
| `documents.read`        | sensitive       | Only the folders and files the owner picked for it, read only                      | gateway `documents`                               | `useDocuments` (`pick`, `list`)     |
| `system.apps`           | system          | Which miniapps exist, their status and grants                                      | gateway `apps`                                    | `useMiniappList`                    |
| `system.usage.miniapps` | system          | Time in the miniapps area, by app and part                                         | gateway `usage/miniapps`                          | `useMiniappUsage`                   |
| `system.storage`        | system          | What miniapps keep: each app's data and files, the limits                          | gateway `storage`                                 | `useStorageInfo`                    |
| `system.wallpaper`      | system          | Set the screen's wallpaper; keep up to 15 pictures for it                          | gateway `wallpaper`                               | `useWallpaper`                      |
| `kernel.appData`        | kernel          | Read and replace any app's data                                                    | gateway `data/:otherId`                           | `useKernel`                         |
| `kernel.apps`           | kernel          | Other apps on the screen or off, their widget on Home; delete their data and files | gateway `apps/:otherId`                           | `useAppManager`                     |
| `kernel.permissions`    | kernel          | Other apps' answers (consent) and what each may read                               | gateway `apps/:otherId/permissions`, `/documents` | `usePermissionManager`              |
| `documents.all`         | kernel, special | Every own Documents file, read only (never managed ones, never the vault)          | gateway `documents`                               | `useDocuments`                      |

"Host only" permissions decide what the host draws; they hold nothing on the server.

`system.storage` never reaches outside miniapps: it counts the apps' folders and saved data only
(`miniappFileService.usageByApp`), never the owner's own files or entry attachments. Documents
shows those itself.

### Documents: picked, or all files

As on a phone (picked photos, or the special "all files access"), never "the whole storage" by
default:

- `documents.read` reads only what the owner picked for that app in Settings: folders (with
  everything inside, now and later) and single files, at most 100 together. Stored per install,
  `users/{uid}/miniapps/{appId}.documentScope` (`{ folders, files }`), set through
  `kernel.permissions` (`PUT gateway/apps/:otherId/documents`); picking anything allows
  `documents.read`, a no or taking the app off the screen forgets the picks. The app's top level
  is what was picked; the path stops at the picked folder; anything else answers 404 like a
  missing id (`documentAccess` in `miniappGatewayService`).
- `documents.all` (kernel tier, `special`) reads every own file. Settings shows a warning with
  what it can do, and Allow is enabled only after a 10-second wait (`SpecialDialog`).
- Both are read only and never reach managed folders (entries, miniapps) or anything inside
  them, nor the vault. A reviewer's trial run reads nothing picked.

### The owner's consent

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

- At launch (`MiniappRuntime`, `launchAsk`): whenever a required one isn't allowed or another
  launch one has no answer. Closing with a required one still off goes back to the screen.
- When used: every toolkit hook that needs a permission review granted but the owner hasn't
  allowed asks by itself, once per opening of the app (`autoAsk`), even after an earlier no;
  `useAskPermission()(p | p[])` asks from a tap every time. `useDocuments().pick()` opens the
  picker.
- Two requests at once wait in line; the same request twice gets one page.
- Answers can be changed any time in Settings' App info (switches, the documents picker). The
  Store page only shows them, with "Manage in Settings".
- A widget of an app with questions left shows "Open <name> to finish setting it up" (`Runtime`).
- System apps hold what review granted, unasked (they come with the site, as a phone's own apps
  do); trial runs in Review use the reviewer's ticks.

### The gateway

`/api/miniapps/apps/:appId/gateway/*`. `appId` is the calling app, sent by the toolkit from its
own definition. `allow()` in `miniappGatewayService` (through `requireAllowed`) requires: the app
is published, granted the permission, on the owner's screen (system apps always are), and allowed
by the owner above the normal tier. `?preview=1` (a reviewer's trial
run) may read with what the app asks for, and never write (`MINIAPP_PREVIEW`). `kernel.apps` and
`kernel.permissions` refuse the calling app itself (`requireOther`); clearing Wallpaper's data is
refused (its pictures are deleted one by one). `review` is refused as a caller.

### Adding a capability

Only after the owner agreed (see the rule at the top). Then, in one change:

1. `shared/types.d.ts`: add it to `MiniappPermission` (and any response type).
2. `server/src/permissions.ts`: an entry in `PERMISSIONS` (tier, label, description).
3. A service function behind `allow(ctx, caller, '<permission>', write?)` and a gateway route
   with zod validation in `miniapps.routes.ts`.
4. A toolkit hook in `sdk/gateway.ts` that checks the permission with `useNeed` (which also
   asks the owner once per opening) and says `denied` without it; export it from `sdk/index.ts`; add it to `NEEDS` in `review/inspect.ts` so Review flags
   an app that uses it without asking.
5. Tests in `server/test/` (granted, not granted, not installed, not allowed by the owner,
   preview). Decide with the owner whether apps should ask for it at launch or when used.
6. Docs: the table above, [API.md](API.md), the toolkit and permission tables in
   `client/miniapps/README.md`.
7. An app that wants it declares it with a reason and raises its `version`; it goes back to
   Review.

## System apps

`system: true` in a manifest (only for apps that come with the site: Settings, Storage, Store,
Wallpaper). Once published, the catalog entry carries `system`; `getState` puts it on every
account, it can't be removed (409 `MINIAPP_SYSTEM`) and the Store lists it apart (decision 38). It
still needs Review like any app, and only granted permissions work. The owner isn't asked about a
system app's permissions.

| App         | Permissions                                                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings`  | `account.profile`, `system.apps`, `system.storage`, `system.usage.miniapps`, `kernel.apps`, `kernel.permissions` (answers requests), `kernel.appData` (reads only), `documents.all` (browses folders when picking), `app.notify` |
| `storage`   | `system.storage`, `system.apps` (reads only, no kernel access; only what miniapps keep)                                                                                                                                          |
| `store`     | `system.apps`, `kernel.apps` (get, remove, widget on Home, delete data), `app.notify`                                                                                                                                            |
| `wallpaper` | `system.wallpaper`, `app.notify`                                                                                                                                                                                                 |

Bootstrap: until the Store is published, a reviewer reaches Review from its icon on the screen,
shown (with a count) whenever an app waits for a decision. Without Settings published, apps can't
ask for anything above the normal tier.

The test app `permission-lab` (not a system app) asks for every permission (required, at
launch, when used, kernel and special ones) with Ask and Try buttons, to see how each request
looks. It never changes or deletes anything.

## Host and app contract

- **Places:** an app sends the owner elsewhere in the miniapps area only with
  `useOpenPlace()`: `home`, `store`, `wallpaper`, `review`, `app:<id>`, `store:<id>` (its Store
  page), `info:<id>` (Settings' App info), `review:<id>` (`pathOf` in `Runtime.tsx`). Nothing
  outside the miniapps area. `/miniapps/store/<id>` redirects to the Store app.
- **Opened for:** `useMiniapp().opened` is a short `kind:id` (or `kind:id:p1+p2`) string the
  host passes in the address (`/miniapps/<id>?open=app:<other>`) or to Settings on top
  (`ask:`, `pick:`), validated by `Runtime.tsx`. The Store uses `app:<id>` for an app's page;
  Settings uses it for requests and for Miniapp info: holding an app on the screen (or right-clicking it) shows a menu with **Miniapp
  info**, which opens Settings at that app's page (`MiniappsPage.tsx` `onHold`,
  `useDragReorder.ts`). Holding still shows the menu; moving the finger after that picks the
  tile up to drag, as before. Without Settings published, Miniapp info opens the Store page.
- **Closing:** `useMiniapp().close` is set only for Settings opened on top of another app.
- **Back:** `useBackToClose(open, onClose)` gives anything an app shows on top a history step,
  so the phone's Back closes it (decision 39).
- **Time:** `useView(name)` names the part on screen; time is recorded per place (decision 35).
