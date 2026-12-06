# Miniapps: the map

Everything about the miniapps area: how it is layered, which doc to read for which job, and the
rules no change may break. Read this first, then the one file for your job.

## The layers, like a phone's

The miniapps area is modelled on Android. From the bottom up:

| Layer               | Here                                                                                                    | Android                                                     | Doc                              |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------- |
| Server (the kernel) | `/api/miniapps`, the gateway, `server/src/permissions.ts`: the only place permissions are decided       | Linux kernel + `system_server` enforcing permissions        | [PLATFORM.md](PLATFORM.md)       |
| Framework           | `client/src/features/miniapp-host/`: registry, runtime, state, layout, toolkits, Settings layer, Review | The Java API framework (ActivityManager, PackageManager...) | [PLATFORM.md](PLATFORM.md)       |
| Kernel apps         | `client/kernel/<id>/`: Launcher (the screen, Home widgets), System UI (an app's window)                 | Platform-signed privileged apps: Launcher, SystemUI         | [KERNEL.md](KERNEL.md)           |
| System miniapps     | `client/miniapps/<id>/` with `system: true`: Settings, Store, Wallpaper, Storage                        | Preinstalled system apps (Settings, Play Store, Wallpapers) | [SYSTEM_APPS.md](SYSTEM_APPS.md) |
| Miniapps            | `client/miniapps/<id>/`: Brush, Speed write, My Miniapps Time, Permission Lab...                        | Apps from the store                                         | `client/miniapps/README.md`      |

- **Kernel apps** are part of the site: built in, no icon, never in the Store or Review, every
  permission, can't be removed. They draw the miniapps interface itself, so the site's own code
  draws none of it.
- **System miniapps** are real miniapps (reviewed, permissions granted in Review, icons, only the
  toolkit), but they come with the site, are on every account and are never asked about
  consent.
- **Miniapps** are reviewed, granted only what Review ticked, and above the normal tier allowed
  by the owner on their account.

## Which doc for which job

| You are about to...                                          | Read                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| build a new miniapp, or change one                           | [`client/miniapps/README.md`](../../client/miniapps/README.md), then RECIPES.md  |
| give miniapps something new (a permission, a hook, a route)  | [PERMISSIONS.md](PERMISSIONS.md), "Adding a capability"; **ask the owner first** |
| change how a permission is asked or answered                 | [PERMISSIONS.md](PERMISSIONS.md), "The owner's consent"                          |
| change the miniapps screen, Home widgets or an app's window  | [KERNEL.md](KERNEL.md) (it is a kernel app, `client/kernel/`)                    |
| add a kernel app, a role, or something to `@miniapp/kernel`  | [KERNEL.md](KERNEL.md)                                                           |
| change Settings, Store, Wallpaper or Storage                 | [SYSTEM_APPS.md](SYSTEM_APPS.md), then the app's folder                          |
| understand isolation, review, the gateway, places            | [PLATFORM.md](PLATFORM.md)                                                       |
| store files for a feature (miniapps, entries, something new) | [../DOCUMENTS_API.md](../DOCUMENTS_API.md), [../STORAGE.md](../STORAGE.md)       |
| step-by-step checklists for all of the above                 | [RECIPES.md](RECIPES.md)                                                         |

## The rules no change may break

1. **A miniapp reaches the site only through `@miniapp/sdk`**, and the server only through
   gateway routes behind a miniapp permission. If what an app needs isn't there (no hook, no
   permission, no route), **stop and tell the owner**: say what is missing and propose it
   (permission name, tier, what it allows, the route, the hook), then wait. Never work around it:
   no importing `client/src` from a miniapp, no `fetch`, no reading the site's state, no route
   outside the gateway, no granting permissions in code, no exceptions to lint.
2. **Authorization is decided only in `server/src/permissions.ts`** (`miniappAllowed`,
   `kernelAppMay`, `isReservedAppId`). The client's checks are for drawing; the server's count.
3. **Only Settings answers permission requests**, through `kernel.permissions`. The site never
   sets an answer itself, and an app never answers for itself.
4. **Kernel apps are only for the framework's own interface.** A feature for the owner (a
   tracker, a tool) is a miniapp, never a kernel app, even if it would be easier.
5. Kernel apps import only `react`, `react-dom`, `lucide-react`, `@miniapp/sdk`,
   `@miniapp/kernel` and their own files; miniapps only `react`, `lucide-react`, `@miniapp/sdk`
   and their own files; `client/src` imports neither (lint enforces all three).
6. **Kernel permissions are system apps' only.** A miniapp that isn't a system app can't ask
   for `kernel.*` at all (the manifest is refused at load, Review won't publish it, and
   `miniappMay` ignores such a grant everywhere on the server). Decision 56.
7. The ids `review`, `launcher` and `system-ui` are never miniapps (`isReservedAppId` on the
   server, `defineMiniapp` and the kernel registry on the client).
8. Files go through `documentService.uploadDocument`; an app's files live only in its own
   managed folder, Documents › AppData › <app id>.
9. Docs change in the same change as the code: the permission table, the API list, the
   toolkit tables, decisions.

## Where the code is

| Part                           | Where                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Miniapps                       | `client/miniapps/<id>/` (`manifest.json`, `icon.svg`, code `index.ts`, `App.tsx`, `Widget.tsx`)       |
| Kernel apps                    | `client/kernel/<id>/` (`index.ts` with `defineKernelApp`, what each role draws)                       |
| Finding apps at build time     | `miniapp-host/registry.ts` (miniapps' manifests and icons), `framework/registry.ts` (kernel apps)     |
| Kernel app ids                 | `shared/kernelApps.json`, the one list (server `KERNEL_APPS`, client `KERNEL_APP_IDS`)                |
| Building the frames' code      | `client/build/miniappFrames.ts` (Vite plugin, esbuild; `virtual:miniapp-frames`)                      |
| Miniapp toolkit (in frames)    | `miniapp-host/sdk/` (alias `@miniapp/sdk`); its bridge and runtime in `sdk/frame/`                    |
| Kernel toolkit                 | `miniapp-host/framework/index.ts` (alias `@miniapp/kernel`)                                           |
| Running a miniapp              | `frame/FrameHost.tsx` (the frame and its bridge), `frame/document.ts`, `frame/routes.ts`, `Frame.tsx` |
| Badges and live icons          | `frame/live.tsx` (hidden frames, `BackgroundFrames` in the shell), `badges.ts`, `MiniappIcon.tsx`     |
| Running a kernel app           | `framework/RoleHost.tsx` (draws a role's holder, in the site's page)                                  |
| Routes drawn by kernel apps    | `framework/HomeScreen.tsx` (`/miniapps`), `framework/AppWindow.tsx` (`/miniapps/:appId`), Home page   |
| The screen's model             | `layout.ts` (tiles, folders, Review's icon), `badges.ts`, `wallpapers.ts`, `launch.ts`                |
| Status and grants              | `access.ts` (`statusOf`, `grantsOf`, `launchAsk`, `askKindOf`, `needsReview`); `api.ts` `enabledApps` |
| Asking the owner               | `framework/requests.ts` (the queue), `client/kernel/permission-controller/`, `SettingsLayer.tsx`      |
| Review                         | `review/ReviewListPage.tsx`, `review/ReviewAppPage.tsx`, `review/inspect.ts` (code report)            |
| Server: install, data, screen  | `services/miniappService.ts`, `data/miniappRepo.ts`                                                   |
| Server: review and catalog     | `services/miniappReviewService.ts`, `data/miniappCatalogRepo.ts`                                      |
| Server: gateway                | `services/miniappGatewayService.ts`                                                                   |
| Server: files                  | `services/miniappFileService.ts` ([../DOCUMENTS_API.md](../DOCUMENTS_API.md))                         |
| Permissions, tiers, kernel ids | `server/src/permissions.ts` (`PERMISSIONS`, `MINIAPP_TIERS`, `miniappAllowed`, `KERNEL_APPS`)         |
| Routes                         | `server/src/routes/miniapps.routes.ts` (all listed in [../API.md](../API.md))                         |
| Lint isolation                 | `client/eslint.config.js`                                                                             |
| Tests                          | `server/test/miniapps*.test.ts`, `consent.test.ts`, `kernelApps.test.ts`, `storage.test.ts`           |

`miniapp-host/` is short for `client/src/features/miniapp-host/`.

## Words

- **Grant**: what Review ticked for an app (catalog `granted`). Nothing else ever works.
- **Consent**: the owner's yes or no on their account, above the normal tier.
- **Allowed**: granted, and (if needed) consented: what the server checks on every call.
- **Gateway**: `/api/miniapps/apps/:appId/gateway/*`, every route an app can reach beyond its own
  data, each behind one permission.
- **Role**: a part of the interface (home screen, Home widgets, app window) drawn by exactly one
  kernel app.
- **Managed folder**: a Documents folder made and owned by a feature (`reservedFor`); AppData is
  the miniapps' one.
