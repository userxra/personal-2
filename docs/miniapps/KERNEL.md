# Miniapps: kernel apps and the framework

Kernel apps draw the miniapps interface: the screen of icons, Home's widgets, the window an app
runs in. They are apps, in their own folders and built on a toolkit, like miniapps, but they are
part of the site: built in, no icon, never in the Store or Review, every permission. The site's
own code (`client/src`) draws none of the miniapps interface; it only shows whichever kernel app
holds each role.

Map of all miniapp docs: [README.md](README.md).

## The model: Android's privileged apps

Android's interface is mostly apps too. Its home screen is a launcher app, its status bar and
navigation are the SystemUI app, and its permission screens come from the PermissionController
package. These are not ordinary apps:

- they ship in the system image, in a `priv-app` directory, signed with the platform key;
- they hold signature and privileged permissions that no store app can get, listed on an
  allowlist (`privapp-permissions.xml`); since Android 9 a device won't boot if a privileged app
  lacks its allowlisted permissions;
- many have no launcher icon, can't be uninstalled, and never come from the store;
- since Android 10, **roles** (RoleManager) say which app does a system job, such as the home
  screen: one holder per role.

Android has no "kernel apps": its kernel is Linux. The name here comes from this site's top
permission tier, also called kernel. Kernel apps are this site's privileged, platform-signed
apps:

| Android                                         | Here                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| `/system/priv-app`, platform-signed             | `client/kernel/<id>/`, in the site's build                                 |
| Privileged permission allowlist                 | `KERNEL_APPS` in `server/src/permissions.ts` (and `KERNEL_APP_IDS` client) |
| Signature permissions / hidden framework APIs   | Every miniapp permission, plus `@miniapp/kernel` (the framework's code)    |
| Roles (RoleManager), e.g. the home role         | `KernelRoles` (`home`, `homeWidgets`, `appWindow`), one holder each        |
| Launcher                                        | `launcher`: the miniapps screen and Home's widgets                         |
| SystemUI                                        | `system-ui`: the window around a running miniapp                           |
| PermissionController                            | The framework's request queue (`Runtime.tsx`) showing Settings on top      |
| Preinstalled system apps (Settings, Play Store) | System miniapps (Settings, Store, Wallpaper, Storage): reviewed, icons     |

Sources: [Android permissions](https://source.android.com/docs/core/permissions),
[Privileged permission allowlist](https://source.android.com/docs/core/permissions/perms-allowlist).

## What a kernel app is

- A folder `client/kernel/<id>/` with `index.ts`:

  ```ts
  import { lazy } from 'react';
  import { defineKernelApp } from '@miniapp/kernel';

  export default defineKernelApp({
    id: 'launcher', // = folder name, listed in KERNEL_APP_IDS and the server's KERNEL_APPS
    name: 'Launcher', // for docs and errors only: no icon, no Store page
    description: 'The miniapps screen, and miniapps’ widgets on Home.',
    version: '1.0.0',
    roles: {
      home: lazy(() => import('./HomeScreen')),
      homeWidgets: lazy(() => import('./HomeWidgets')),
    },
  });
  ```

- It may import `react`, `react-dom`, `lucide-react`, `@miniapp/sdk`, `@miniapp/kernel` and its
  own files (`./x`), and use no `fetch`, storage, cookies or `eval` (lint). Everything else of the
  site comes through `@miniapp/kernel`.
- It runs in `KernelRuntime`: the same context as a miniapp, so `@miniapp/sdk` hooks work in it,
  but holding every permission, never asking, never in a trial. Its gateway calls carry its own
  id and the server lets them through (`kernelAppMay`).
- It is never in the catalog, the Store, Review or the miniapps state; it has no consent, no
  install and can't be removed. Its own saved data (`useAppData`) is kept under its id but never
  listed as a miniapp's.
- No miniapp can take its id, manage it, read or write its data, or change its permissions
  (`isReservedAppId`, `requireOther`, `requireMiniapp` in the gateway).

## The kernel apps

| Id          | Roles                 | Draws                                                                                                   | Files                                                                                                      |
| ----------- | --------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `launcher`  | `home`, `homeWidgets` | `/miniapps`: wallpaper, clock, icons, folders, widgets, badges, arranging, Miniapp info; Home's widgets | `HomeScreen.tsx`, `FolderView.tsx`, `tiles.tsx`, `useDragReorder.ts`, `HomeWidgets.tsx`, `ClockWidget.tsx` |
| `system-ui` | `appWindow`           | `/miniapps/:appId`: the title bar or full screen, and "not found / waiting / not on your screen"        | `AppWindow.tsx`                                                                                            |

## Roles

`KernelRoles` in `miniapp-host/framework/types.ts` lists each role and the props its holder gets.
`RoleHost` draws the holder of a role inside `KernelRuntime`; the site places it:

| Role          | Where the site shows it                              | Props       |
| ------------- | ---------------------------------------------------- | ----------- |
| `home`        | route `/miniapps` (`framework/HomeScreen.tsx`)       | none        |
| `homeWidgets` | the Home page (`features/home/HomePage.tsx`)         | none        |
| `appWindow`   | route `/miniapps/:appId` (`framework/AppWindow.tsx`) | `{ appId }` |

Exactly one kernel app holds each role; two holders throw when the site loads
(`holderOf` in `framework/registry.ts`). A role with no holder draws nothing.

## The framework toolkit, `@miniapp/kernel`

`miniapp-host/framework/index.ts` (alias in `vite.config.ts` and `tsconfig.json`). It exposes the
site's own code as is: the miniapps state and its hooks (`useMiniappState`, `useSetInstall`,
`useSetLayout`, `enabledApps`), the rules (`access.ts`: `may`, `statusOf`...), the screen's model
(`layout.ts`, `badges.ts`, `launch.ts`, `wallpapers.ts`, `pictureTone.ts`, `iconLooks.ts`),
running a miniapp (`MiniappRuntime`, `MiniappFrame`, `pathOf`, `miniappById`, `MINIAPPS`), icons
(`MiniappIcon`), and the site's UI and plumbing (`Page`, `PAGE_FRAME`, `Dialog`, `PointMenu`,
`Loading`, `useToast`, `errorMessage`, `useBackToClose`, `useHoldWork`, `cn`, `Link`,
`useNavigate`, `useParams`).

Miniapps can't import it (lint). Kernel apps never import `client/src` by path, only this.

## Threat model

Kernel apps run in the site's own page, like miniapps (decision 34): the boundary is the build,
lint and review of the code in this repository, not a sandbox. A kernel app is as trusted as the
site itself, which is why there are only a few, each drawing a part of the framework. The server
trusts a kernel id as a caller because only the owner's own signed-in browser calls the API, and
everything a kernel app can reach is already the owner's.

## Adding or changing

Recipes with checklists: [RECIPES.md](RECIPES.md). In short:

- **Change the screen, Home widgets or an app's window:** edit the kernel app's files. If it
  needs something of the site that `@miniapp/kernel` doesn't export, export it there (one line)
  and list it above.
- **A new role:** add it to `KernelRoles` (with its props), give it to one kernel app, and place a
  `RoleHost role="..."` where the site shows it. Document it in the roles table.
- **A new kernel app** (only for a part of the framework's own interface, and only with the
  owner's agreement): add its id to `KERNEL_APP_IDS` (client) and `KERNEL_APPS` (server)
  together, create `client/kernel/<id>/index.ts` with `defineKernelApp`, give it its roles, add
  tests in `server/test/kernelApps.test.ts`, and update this file and decision 49.
- **Never** make an owner's feature a kernel app to skip Review or permissions: that is a miniapp.
