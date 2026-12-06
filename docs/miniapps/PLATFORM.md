# Miniapps: the platform

How miniapps are isolated, how they come and go, the gateway they reach the server through, and
the contract between the host and an app. The map of all miniapp docs is
[README.md](README.md).

## Isolation

- **Each miniapp runs in its own sandboxed frame** (decision 51), so its permissions hold even
  against a dishonest app:
  1. **The site never runs an app's code.** It reads only the app's `manifest.json` and
     `icon.svg`, as data (`miniapp-host/registry.ts`); the icon is shown as an `<img>` (an SVG
     image runs no script and loads nothing). Badges and live icons are worked out by the app's
     own code in a hidden frame (`frame/live.tsx`) and checked before they are shown.
  2. **The frame:** an `<iframe sandbox="allow-scripts">` (no `allow-same-origin`: an opaque
     origin of its own, so no cookies, no storage, no access to the site's page; no popups, no
     navigating the site, no forms) whose document is built by the site (`frame/document.ts`,
     `srcdoc`): the site's styles with the Latin fonts inlined, then the frame runtime and the
     app's script, inline. Its Content-Security-Policy is `default-src 'none'` with inline
     scripts and styles and `data:`/`blob:` pictures, media and fonts: **no network at all**.
     An app granted `app.internet` reaches the hosts approved for it in Review only through the
     bridge and the server (`gateway/internet`, [PERMISSIONS.md](PERMISSIONS.md), "The
     internet"), never from its frame.
  3. **The bridge** (`frame/FrameHost.tsx`, frame side `sdk/frame/`): everything the app reaches
     is a `postMessage` the site answers. The site takes a message only from that frame's window
     with origin `null`, and **the app's id is the frame's, never what a message says**. It sends
     requests only to the app's own routes (`/miniapps/apps/<id>/data`, `.../gateway/...`) and the
     permission catalog (`frame/routes.ts`); in a trial run only reads, as previews. Pictures and
     files: the site reads the bytes and the frame shows them from a `blob:` address. Toasts need
     `app.notify`, the status bar `app.fullScreen`, checked by the site too.
  4. **The server** checks every permission again on every gateway route, and refuses any request
     with `Origin: null` (`middleware/originGuard.ts`), so a request out of a frame would get
     nowhere even if one got out.
  5. **Lint and Review** still apply: imports limited to `react`, `lucide-react`, `@miniapp/sdk`
     and the app's own files; no `fetch`, storage, cookies, `eval`, `window.open`; the toolkit
     itself may not import the site's network, storage or router (it is built into the frame).
     The owner reads the code report and the source before granting anything.
- **What isolation doesn't stop:** an app can leak what it was _allowed_ to read by loading
  another page in its own frame (the address carries data); the site then stops the frame
  (it loaded twice) and sends it nothing more, but what left is gone. Nothing it wasn't granted
  can leak. Programmatic focus without a tap is blocked in a frame (a text field focuses on the
  first tap).
- **The frames' code** is built by `client/build/miniappFrames.ts` (esbuild): `runtime.js`
  (React, the toolkit, `sdk/frame/start.tsx`) once, and `<app id>.js` per app with React and the
  toolkit taken from the runtime. In a build they are `miniapp-frames/<name>-<hash>.js` (precached
  for offline use); in development they are built when first asked for, and open frames reload
  after a change. The site finds them in `virtual:miniapp-frames`.
- **Starting fast** (decision 54): a frame's document is put together once per app
  (`frameDocument`, also called while an icon's opening animation plays); its reads are answered
  from the page's last answer and read again behind it (`answers` in `FrameHost.tsx`: memory only,
  forgotten on any change, never for a trial run); a widget opens at its last height; a frame is
  shown, faded in, once it says `shown` (the runtime sends it after the app's own content is
  drawn) or after a short wait. Badges and live icons last worked out are kept on the device
  with the query cache and shown at once; their hidden frames start when the page is idle and
  stay three minutes after nothing shows the app.
- **No forms:** the sandbox has no `allow-forms`, so a `<form>` never submits (not even to
  run its `onSubmit`); apps use buttons and Enter key handlers.
- **Places a frame is shown:** an app's screen (`AppWindow`, filling the screen under the title
  bar, or all of it full screen; the frame scrolls by itself), its widget (sized to its content),
  Settings on top of another app (the permission controller), a reviewer's trial run, and hidden
  frames for badges and live icons.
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
refused (its pictures are deleted one by one). `review` is refused as a caller. A kernel app (`shared/kernelApps.json`) calls with its own id and
holds every permission without a catalog entry, install or consent (`kernelAppMay`); it can't be
tried in Review, and no app can manage it, its data or its permissions (`requireOther`,
`requireMiniapp`).

## Host and app contract

- **Places:** an app sends the owner elsewhere in the miniapps area only with
  `useOpenPlace()`: `home`, `store`, `wallpaper`, `review`, `app:<id>`, `store:<id>` (its Store
  page), `info:<id>` (Settings' App info), `review:<id>` (`pathOf` in `frame/routes.ts`, applied by the site when the frame asks). Nothing
  outside the miniapps area. `/miniapps/store/<id>` redirects to the Store app.
- **Opened for:** `useMiniapp().opened` is a short `kind:id` (or `kind:id:p1+p2`) string the
  host passes in the address (`/miniapps/<id>?open=app:<other>`) or to Settings on top
  (`ask:`, `pick:`), validated by `OPENED` in `frame/routes.ts`. The Store uses `app:<id>` for an app's page;
  Settings uses it for requests and for Miniapp info: holding an app on the screen (or right-clicking it) shows a menu with **Miniapp
  info**, which opens Settings at that app's page (`client/kernel/launcher/HomeScreen.tsx` `onHold`,
  `useDragReorder.ts`); holding an icon inside an open folder shows its menu too (Miniapp info,
  Take out of folder, Edit folder: `FolderView.tsx`). Holding still shows the menu; moving the finger after that picks the
  tile up to drag, as before. Without Settings published, Miniapp info opens the Store page.
- **Closing:** `useMiniapp().close` is set only for Settings opened on top of another app.
- **Back:** the title bar's back link (`MiniappFrame`) steps back in history when the app was
  opened from the page it names (the launcher opens apps with `openedFrom('/miniapps')`), so the
  phone's Back afterwards never returns into the app. `useBackToClose(open, onClose)` gives anything an app shows on top a history step,
  so the phone's Back closes it (decision 39). The frame has no history of its own: the site adds
  the entry and tells the frame when Back reaches it (`sdk/frame/back.ts`).
- **Time:** `useView(name)` names the part on screen; time is recorded per place (decision 35).
