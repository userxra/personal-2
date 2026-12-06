# Miniapps: the platform

How miniapps are isolated, how they come and go, the gateway they reach the server through, and
the contract between the host and an app. The map of all miniapp docs is
[README.md](README.md).

## Isolation

- Apps live in the site's own page (no sandbox): decision 34 in [../DECISIONS.md](../DECISIONS.md). What holds them in:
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
  That id can't be used by an app and is refused as a gateway caller. The miniapps screen and an
  app's window are drawn by kernel apps ([KERNEL.md](KERNEL.md)), which are part of the site,
  not miniapps.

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

## The gateway

`/api/miniapps/apps/:appId/gateway/*`. `appId` is the calling app, sent by the toolkit from its
own definition. `allow()` in `miniappGatewayService` (through `requireAllowed`) requires: the app
is published, granted the permission, on the owner's screen (system apps always are), and allowed
by the owner above the normal tier. `?preview=1` (a reviewer's trial
run) may read with what the app asks for, and never write (`MINIAPP_PREVIEW`). `kernel.apps` and
`kernel.permissions` refuse the calling app itself (`requireOther`); clearing Wallpaper's data is
refused (its pictures are deleted one by one). `review` is refused as a caller. A kernel app (`launcher`, `system-ui`) calls with its own id and
holds every permission without a catalog entry, install or consent (`kernelAppMay`); it can't be
tried in Review, and no app can manage it, its data or its permissions (`requireOther`,
`requireMiniapp`).

## Host and app contract

- **Places:** an app sends the owner elsewhere in the miniapps area only with
  `useOpenPlace()`: `home`, `store`, `wallpaper`, `review`, `app:<id>`, `store:<id>` (its Store
  page), `info:<id>` (Settings' App info), `review:<id>` (`pathOf` in `Runtime.tsx`). Nothing
  outside the miniapps area. `/miniapps/store/<id>` redirects to the Store app.
- **Opened for:** `useMiniapp().opened` is a short `kind:id` (or `kind:id:p1+p2`) string the
  host passes in the address (`/miniapps/<id>?open=app:<other>`) or to Settings on top
  (`ask:`, `pick:`), validated by `Runtime.tsx`. The Store uses `app:<id>` for an app's page;
  Settings uses it for requests and for Miniapp info: holding an app on the screen (or right-clicking it) shows a menu with **Miniapp
  info**, which opens Settings at that app's page (`client/kernel/launcher/HomeScreen.tsx` `onHold`,
  `useDragReorder.ts`). Holding still shows the menu; moving the finger after that picks the
  tile up to drag, as before. Without Settings published, Miniapp info opens the Store page.
- **Closing:** `useMiniapp().close` is set only for Settings opened on top of another app.
- **Back:** `useBackToClose(open, onClose)` gives anything an app shows on top a history step,
  so the phone's Back closes it (decision 39).
- **Time:** `useView(name)` names the part on screen; time is recorded per place (decision 35).
