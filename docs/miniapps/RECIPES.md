# Miniapps: recipes

Step-by-step checklists for the usual jobs. Each ends with the same checks: `npm run typecheck`,
`npm run lint`, `npm test`, `npm run build`, and a look in the browser at ~390px and ~1440px
(ports other than 4000 and 5173). Map of all miniapp docs: [README.md](README.md).

## Add a miniapp

1. Read [`client/miniapps/README.md`](../../client/miniapps/README.md) (rules, manifest, toolkit,
   icon, checklist).
2. Make `client/miniapps/<id>/` with `manifest.json`, `icon.svg`, `index.ts` (`defineMiniapp`)
   and `App.tsx`, optional `Widget.tsx`. The id is the folder name; never `review` or a kernel
   app's id (`shared/kernelApps.json`); never renamed later.
3. In the manifest, declare every permission with a reason, and for each above the normal tier whether it is
   `required` (asked at launch), `askWhenUsed`, or (neither) asked at first launch.
4. Use only `@miniapp/sdk`. If something is missing, **stop and ask the owner** (see "Add a
   permission or toolkit hook").
5. Don't touch `client/src`, `client/kernel` or the server. The registry finds the app by itself
   and the frames' build bundles its code (`client/build/miniappFrames.ts`).
6. It appears in Store → Review as waiting. The owner publishes it with the permissions they
   tick; until then it isn't in the Store.
7. Add it to `docs/FEATURES.md` (Miniapps row).

## Change a miniapp

1. Raise `version` in its `manifest.json` with every change (a new version goes back to Review; the
   approved one keeps running meanwhile).
2. Asking for a new permission: add it with a reason (and `required`/`askWhenUsed`); the owner
   ticks it in Review.
3. Never change its id (its data is stored under it).
4. Its saved data must stay readable: give the manifest's `initialData` new fields' defaults and use `merge` if
   the shape changes.

## Add a permission or toolkit hook (a capability)

Only once the owner agreed. Propose first: name (`<area>.<thing>`), tier, what it allows and
doesn't, the route, the hook, who would use it.

1. `shared/types.d.ts`: add it to `MiniappPermission` and any response types.
2. `server/src/permissions.ts`: an entry in `PERMISSIONS` (tier, label, description; `special`
   for a warned, special access).
3. `server/src/services/miniappGatewayService.ts`: a function starting with
   `await allow(ctx, caller, '<permission>', write?)`; if it acts on another app, call
   `requireOther` (or `requireMiniapp` for data).
4. `server/src/routes/miniapps.routes.ts`: a gateway route `/apps/:appId/gateway/...` with zod for
   params, query and body, using `callerOf(req)`.
5. Tests in `server/test/`: granted and allowed works; not granted, not installed, not allowed by
   the owner, and a preview write are refused; a kernel app works.
   Any `gateway/...` route is reachable from a frame (the server decides); a route that returns
   a file's bytes for `<AppImage>` must also end in `/file`, `/thumb` or `/legacy/<v>`
   (`fileRouteOf` in `frame/routes.ts`).
6. `client/src/features/miniapp-host/sdk/gateway.ts`: a hook that calls `useNeed('<permission>')`
   (it asks the owner once per opening) and returns `denied` without it; export it from
   `sdk/index.ts`; add it to `NEEDS` in `review/inspect.ts`.
7. Permission Lab: a Try for it (`client/miniapps/permission-lab/App.tsx`), a reason in its
   manifest, raise its version.
8. Docs: the table in [PERMISSIONS.md](PERMISSIONS.md), [../API.md](../API.md), the toolkit and
   permission tables in `client/miniapps/README.md`, a decision if it changes a rule.

## Change how asking works

An app's frame asks (`ask`, `auto-ask`, `pick` over the bridge; `launchAsk` before it starts).
`FrameHost.tsx` checks it may ask at all, then queues the request with the permission controller
(`requestFromController` in `framework/requests.ts`); the controller kernel app
(`client/kernel/permission-controller/`) shows Settings on top (`SettingsLayer.tsx`) with
`opened` = `ask:<id>:<p1>+<p2>` or `pick:<id>` (checked by `OPENED` in `frame/routes.ts`;
permission ids may contain capitals, such as `kernel.appData`). Settings reads it in `client/miniapps/settings/App.tsx` (`startOf`) and
answers in `AskPage.tsx` through `usePermissionManager`. The server's rules are `setConsent` and
`setAppDocuments`. Keep: only Settings answers; a no is never stored for a permission the owner
wasn't shown; the app's id comes from its frame, never from its message.

## Make an app a system app

See [SYSTEM_APPS.md](SYSTEM_APPS.md): `system: true`, raise the version, publish in Review, add
it to the table there. Only for apps that come with the site.

## Change the miniapps screen, Home widgets or an app's window

These are kernel apps: `client/kernel/launcher/` and `client/kernel/system-ui/`
([KERNEL.md](KERNEL.md)). Import the site only through `@miniapp/kernel`; if it lacks something,
export it from `client/src/features/miniapp-host/framework/index.ts` and list it in KERNEL.md.
Keep the look (docs/DESIGN_SYSTEM.md); no unasked restyling.

## Add a kernel app or a role

Only for the framework's own interface, and with the owner's agreement. Follow "Adding or
changing" in [KERNEL.md](KERNEL.md): the id in `shared/kernelApps.json` (both apps read it), the folder with
`defineKernelApp`, roles in `KernelRoles` and a `RoleHost` where the site shows them, tests in
`server/test/kernelApps.test.ts`, docs and a decision.

## Add a place an app can send the owner to

`MiniappPlaceLink` in `sdk/context.ts`, `pathOf` in `frame/routes.ts`, the "Places" item in
[PLATFORM.md](PLATFORM.md), and the README's toolkit table. Only places inside the miniapps
area.

## Change what a frame can do (the bridge)

Only with the owner's agreement: the bridge is the isolation boundary (decision 51).

1. The frame side: `sdk/frame/` (`bridge.ts` `call`/`send`, `start.tsx`); the toolkit hook that
   uses it in `sdk/`.
2. The site side: a `case` in `handle` in `frame/FrameHost.tsx`. Take the app's id from the
   frame, never from the message; check every argument's type and size; check the permission
   it needs on the site too; refuse it in a trial run if it changes anything.
3. Types shared by both sides in `sdk/frame/protocol.ts`.
4. Never: `allow-same-origin` or other sandbox flags, loosening `FRAME_CSP` in
   `frame/document.ts`, or letting a frame name the path's app.
5. Docs: "Isolation" in [PLATFORM.md](PLATFORM.md), the toolkit table in
   `client/miniapps/README.md`.

## Store files for a feature

Read [../DOCUMENTS_API.md](../DOCUMENTS_API.md). Miniapps already have `app.files` (their own
folder in Documents › AppData); a new kind of storage for apps is a new capability (above).

## Test and look at it

- Server tests use in-memory fakes (`server/test/memory*.ts`); a published app in a test:
  `publishForTest(id, granted)`; a system app: `systemAppForTest(id, granted)`; the owner's answer
  through Settings: `answerForTest(agent, id, { perm: true })`.
- To look at it locally without real data: a throwaway vitest file that publishes the apps with
  `publishForTest`, logs in a seeded owner (`loggedInAs('superadmin', 0)`) and runs
  `app.listen(<port>)`, plus a Vite config proxying `/api` to that port. Delete both before
  committing.
