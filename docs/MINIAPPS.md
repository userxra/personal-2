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
| Running an app                | `Runtime.tsx` (context: grants, trial, `go`, `opened`), `Frame.tsx`                          |
| Screen, Store, Wallpaper      | `MiniappsPage.tsx`, `StorePage.tsx`, `StoreAppPage.tsx`, `WallpaperPage.tsx`                 |
| Status and grants             | `access.ts` (`statusOf`, `grantsOf`, `may`, `needsReview`); `enabledApps` in `api.ts`        |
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
- `store`, `wallpaper` and `review` are the host's own pages, not miniapps; those ids can't be
  used by an app, and they are refused as gateway callers.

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

## Permissions

Four tiers, decided in `permissions.ts`. Each permission is granted per app in Review, and only
what was granted works.

| Permission              | Tier      | Allows                                                           | Server check                 | Toolkit                             |
| ----------------------- | --------- | ---------------------------------------------------------------- | ---------------------------- | ----------------------------------- |
| `app.storage`           | normal    | Its own JSON data                                                | `miniappService` data routes | `useAppData`                        |
| `app.widget`            | normal    | A widget on Home and on the screen                               | `setInstall` (`onHome`)      | host draws `Widget` only if granted |
| `app.badge`             | normal    | A red badge on its icon                                          | (host only)                  | `badge()` in the manifest           |
| `app.liveIcon`          | normal    | An icon that follows its data                                    | (host only)                  | `liveIcon()` in the manifest        |
| `app.fullScreen`        | normal    | No title bar; colouring the status bar                           | (host only)                  | `fullScreen`, `useStatusBarColor`   |
| `app.notify`            | normal    | Short messages (toasts)                                          | (host only)                  | `useToast`                          |
| `app.files`             | sensitive | Files of its own in Documents / Miniapps / <id>, limited         | gateway `files`              | `useAppFiles`                       |
| `account.profile`       | sensitive | The owner's display name and since when                          | gateway `profile`            | `useAccountProfile`                 |
| `system.apps`           | system    | Which miniapps exist, their status and grants                    | gateway `apps`               | `useMiniappList`                    |
| `system.usage.miniapps` | system    | Time in the miniapps area, by app and part                       | gateway `usage/miniapps`     | `useMiniappUsage`                   |
| `system.storage`        | system    | How much is stored where                                         | gateway `storage`            | `useStorageInfo`                    |
| `kernel.appData`        | kernel    | Read and replace any app's data                                  | gateway `data/:otherId`      | `useKernel`                         |
| `kernel.apps`           | kernel    | Put other apps on the screen or off; delete their data and files | gateway `apps/:otherId`      | `useAppManager`                     |

"Host only" permissions decide what the host draws; they hold nothing on the server.

### The gateway

`/api/miniapps/apps/:appId/gateway/*`. `appId` is the calling app, sent by the toolkit from its
own definition. `allow()` in `miniappGatewayService` requires: the app is published, granted the
permission, and on the owner's screen (system apps always are). `?preview=1` (a reviewer's trial
run) may read with what the app asks for, and never write (`MINIAPP_PREVIEW`). `kernel.apps`
refuses the calling app itself and Wallpaper (`requireOther`); the built-in ids are refused as
callers.

### Adding a capability

Only after the owner agreed (see the rule at the top). Then, in one change:

1. `shared/types.d.ts`: add it to `MiniappPermission` (and any response type).
2. `server/src/permissions.ts`: an entry in `PERMISSIONS` (tier, label, description).
3. A service function behind `allow(ctx, caller, '<permission>', write?)` and a gateway route
   with zod validation in `miniapps.routes.ts`.
4. A toolkit hook in `sdk/gateway.ts` that checks `grants.has(...)` and says `denied` without
   it; export it from `sdk/index.ts`; add it to `NEEDS` in `review/inspect.ts` so Review flags
   an app that uses it without asking.
5. Tests in `server/test/` (granted, not granted, not installed, preview).
6. Docs: the table above, [API.md](API.md), the toolkit and permission tables in
   `client/miniapps/README.md`.
7. An app that wants it declares it with a reason and raises its `version`; it goes back to
   Review.

## System apps

`system: true` in a manifest (only for apps that come with the site: Storage and Settings).
Once published, the catalog entry carries `system`; `getState` puts it on every account, it can't
be removed (409 `MINIAPP_SYSTEM`) and the Store lists it apart (decision 38). It still needs
Review like any app, and only granted permissions work.

| App        | Permissions                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `storage`  | `system.storage`, `system.apps` (reads only, no kernel access)                                                                             |
| `settings` | `account.profile`, `system.apps`, `system.storage`, `system.usage.miniapps`, `kernel.apps`, `kernel.appData` (reads only, for "Show data") |

## Host and app contract

- **Places:** an app sends the owner elsewhere in the miniapps area only with
  `useOpenPlace()`: `home`, `store`, `wallpaper`, `app:<id>`, `store:<id>` (`pathOf` in
  `Runtime.tsx`). Nothing outside the miniapps area.
- **Opened for:** `useMiniapp().opened` is a short `kind:id` string the host passes in the
  address (`/miniapps/<id>?open=app:<other>`), validated by `Runtime.tsx`. Today only Settings
  uses it: holding an app on the screen (or right-clicking it) shows a menu with **Miniapp
  info**, which opens Settings at that app's page (`MiniappsPage.tsx` `onHold`,
  `useDragReorder.ts`). Holding still shows the menu; moving the finger after that picks the
  tile up to drag, as before. Without Settings published, Miniapp info opens the Store page.
- **Back:** `useBackToClose(open, onClose)` gives anything an app shows on top a history step,
  so the phone's Back closes it (decision 39).
- **Time:** `useView(name)` names the part on screen; time is recorded per place (decision 35).
