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
| Privileged permission allowlist                 | `shared/kernelApps.json` (server `KERNEL_APPS`, client `KERNEL_APP_IDS`)   |
| Signature permissions / hidden framework APIs   | Every miniapp permission, plus `@miniapp/kernel` (the framework's code)    |
| Roles (RoleManager), e.g. the home role         | `KernelRoles` (`home`, `homeWidgets`, `appWindow`, `permissionController`) |
| Launcher                                        | `launcher`: the miniapps screen and Home's widgets                         |
| SystemUI                                        | `system-ui`: the window around a running miniapp                           |
| PermissionController                            | `permission-controller`: the request queue, showing Settings on top        |
| Preinstalled system apps (Settings, Play Store) | System miniapps (Settings, Store, Wallpaper, Storage): reviewed, icons     |

Sources: [Android permissions](https://source.android.com/docs/core/permissions),
[Privileged permission allowlist](https://source.android.com/docs/core/permissions/perms-allowlist).

## What a kernel app is

- A folder `client/kernel/<id>/` with `index.ts`:

  ```ts
  import { lazy } from 'react';
  import { defineKernelApp } from '@miniapp/kernel';

  export default defineKernelApp({
    id: 'launcher', // = folder name, listed in shared/kernelApps.json
    name: 'Launcher', // for docs and errors only: no icon, no Store page
    description: 'The miniapps screen, and miniapps’ widgets on Home.',
    version: '1.0.0',
    roles: {
      home: lazy(() => import('./HomeScreen')),
      homeWidgets: lazy(() => import('./HomeWidgets')),
    },
  });
  ```

- It may import `react`, `react-dom`, `lucide-react`, `@miniapp/kernel` and its own files
  (`./x`), and use no `fetch`, storage, cookies or `eval` (lint). Everything of the site comes
  through `@miniapp/kernel`. (`@miniapp/sdk` is for miniapps and runs only in their frames.)
- It runs in the site's own page, not a frame (`RoleHost`): it is part of the site, built and
  reviewed with it. If it calls the gateway, it calls with its own id and the server lets it
  through with every permission (`kernelAppMay`).
- It is never in the catalog, the Store, Review or the miniapps state; it has no consent, no
  install and can't be removed. Its own saved data (`useAppData`) is kept under its id but never
  listed as a miniapp's.
- No miniapp can take its id, manage it, read or write its data, or change its permissions
  (`isReservedAppId`, `requireOther`, `requireMiniapp` in the gateway).

## The kernel apps

| Id                      | Roles                  | Draws                                                                                                   | Files                                                                                                      |
| ----------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `launcher`              | `home`, `homeWidgets`  | `/miniapps`: wallpaper, clock, icons, folders, widgets, badges, arranging, Miniapp info; Home's widgets | `HomeScreen.tsx`, `FolderView.tsx`, `tiles.tsx`, `useDragReorder.ts`, `HomeWidgets.tsx`, `ClockWidget.tsx` |
| `system-ui`             | `appWindow`            | `/miniapps/:appId`: the title bar or full screen, and "not found / waiting / not on your screen"        | `AppWindow.tsx`                                                                                            |
| `permission-controller` | `permissionController` | Settings on top for each permission request, one at a time (Android's PermissionController)             | `PermissionController.tsx`                                                                                 |

## Roles

`KernelRoles` in `miniapp-host/framework/types.ts` lists each role and the props its holder gets.
`RoleHost` draws the holder of a role (with its own error boundary); the site places it:

| Role                   | Where the site shows it                                       | Props       |
| ---------------------- | ------------------------------------------------------------- | ----------- |
| `home`                 | route `/miniapps` (`framework/HomeScreen.tsx`)                | none        |
| `homeWidgets`          | the Home page (`features/home/HomePage.tsx`)                  | none        |
| `appWindow`            | route `/miniapps/:appId` (`framework/AppWindow.tsx`)          | `{ appId }` |
| `permissionController` | once in the signed-in shell (`components/shell/AppShell.tsx`) | none        |

Exactly one kernel app holds each role; two holders throw when the site loads
(`holderOf` in `framework/registry.ts`). A role with no holder draws nothing.

## The framework toolkit, `@miniapp/kernel`

`miniapp-host/framework/index.ts` (alias in `vite.config.ts` and `tsconfig.json`). It exposes the
site's own code as is: the miniapps state and its hooks (`useMiniappState`, `useSetInstall`,
`useSetLayout`, `enabledApps`), the rules (`access.ts`: `may`, `statusOf`...), the screen's model
(`layout.ts`, `badges.ts`, `launch.ts`, `wallpapers.ts`, `pictureTone.ts`, `iconLooks.ts`),
running a miniapp in its frame (`MiniappHost`, `MiniappFrame`, `pathOf`, `miniappById`,
`MINIAPPS`), the permission queue (`usePermissionQueue`, `SettingsLayer`, `settingsReady`), icons
(`MiniappIcon`), and the site's UI and plumbing (`Page`, `PAGE_FRAME`, `Dialog`, `PointMenu`,
`Loading`, `useToast`, `errorMessage`, `useBackToClose`, `openedFrom`, `useHoldWork`, `cn`, `useNow`, `Link`,
`useNavigate`, `useParams`).

Miniapps can't import it (lint). Kernel apps never import `client/src` by path, only this.

## Threat model

Kernel apps run in the site's own page, unlike miniapps (which run in sandboxed frames, decision
51): the boundary is the build, lint and review of the code in this repository, not a sandbox. A kernel app is as trusted as the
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
  owner's agreement): add its id to `shared/kernelApps.json` (the one list: the server's
  `KERNEL_APPS` and the client's `KERNEL_APP_IDS` both read it; the site refuses to load if a
  listed id has no folder), create `client/kernel/<id>/index.ts` with `defineKernelApp`, give it its roles, add
  tests in `server/test/kernelApps.test.ts`, and update this file and decision 49.
- **Never** make an owner's feature a kernel app to skip Review or permissions: that is a miniapp.
