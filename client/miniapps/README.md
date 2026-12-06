# Miniapps

Small, optional apps that live on the **Miniapps** screen (More → Miniapps), are switched on and
off in its **Store**, and can show a **widget on Home**. They are separate from the website's own
code: the site finds them by itself, and a miniapp can only use the toolkit `@miniapp/sdk`. Each
app runs in its own **sandboxed frame**: an iframe with an origin of its own, no network, no
cookies and no storage. The toolkit reaches the site for it, through messages the site checks
against the app's permissions.

This file is the recipe. To make a new miniapp, follow it; nothing outside this folder needs to
change. How the platform works underneath (isolation, every permission, the gateway, review,
system apps, kernel apps): [`docs/miniapps/README.md`](../../docs/miniapps/README.md); step-by-step
checklists: [`docs/miniapps/RECIPES.md`](../../docs/miniapps/RECIPES.md).

**If your app needs something the toolkit doesn't offer** (a hook, a permission, data from the
site), don't build around it: stop and tell the owner what is missing and how you would add it.
It is added only once they agree (`docs/miniapps/PERMISSIONS.md`, "Adding a capability").

## Rules

- One folder per app: `client/miniapps/<id>/`. The folder name is the app's `id`: lower-case
  letters, digits and dashes (`water`, `mood-log`). Not `review` or a kernel app's id
  (`shared/kernelApps.json`). **Never rename it**
  once used: the app's saved data is stored under its id.
- A miniapp may import **only**: `react`, `lucide-react`, `@miniapp/sdk`, and its own files
  (`./something`). Lint fails on anything else (the site's code, other miniapps, other packages).
  The site never imports a miniapp either.
- It may not ask for a **kernel permission** (`kernel.apps`, `kernel.appData`,
  `kernel.permissions`) unless it is a system app: the site refuses the manifest when it loads,
  Review can't publish it and the server never lets it use one.
- It may not use `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `sessionStorage`,
  `indexedDB`, cookies, `eval` or `window.open` (lint fails), and in its frame none of them would
  work anyway: data and anything outside the app come only through the toolkit, behind its
  permissions. Pictures and files come as sources shown with `<AppImage>` or `useBlobUrl`, never
  as web addresses.
- Its `manifest.json` declares its `version`, `category`, `author` and every permission it needs, with a reason,
  and, above the normal tier, when the owner is asked for each (`required`, `askWhenUsed`: see
  "Asking the owner").
  It reaches the Store only once the owner approves it in **Store → Review** (see "Permissions").
- No server code, no new pages, no changes to `client/src`. Data, routes, the Store, icons and
  widgets come from the framework.
- Inside, look like the rest of the site, not like a generated app: the site's colour tokens, its
  type (serif for big numbers and titles, sans for the rest), small radii, hairlines rather than
  boxes, no gradients, glows or glossy effects. The exception is a mascot's own artwork, which
  may be a detailed illustration with shading, light and effects (Brush's Molar).
- The icon should look like a real phone app's: a clear, confident colour (or a two-colour
  `gradient`, top left to bottom right) and a large, bold glyph. No shadows or bevels: the
  framework draws the squircle and nothing else. The picture is `icon.svg`: it looks best as a
  filled shape in `currentColor` (the manifest's `icon.color`, default white) with cut-outs drawn
  in `var(--icon-bg)` (the icon's colour), like Brush's tooth and the Store icon; a white icon
  with a full-colour picture works too (the Wallpaper icon). A lucide icon's SVG works but looks
  plainer. A mascot app can instead fill the icon with a whole picture (`"fill": true`) on one
  flat colour, like Brush. The SVG is shown as an image: no scripts, no external files, no CSS
  variables other than those two.
- Keep it simple and small. Style with Tailwind classes and the site's colour tokens (`bg-surface`,
  `border-line`, `text-ink`, `text-ink-muted`, `text-ink-faint`, `text-accent`, `bg-ok/10`,
  `text-bad`…), so it works in dark and light mode. An app may have its own accent colours.
- No emojis in code. Use `lucide-react` icons or small inline SVGs.
- No `<form>` submitting: the frame may not submit forms (its sandbox has no `allow-forms`), so a
  submit event never comes. Use a button's `onClick`, and handle Enter in `onKeyDown`.
- Mobile first: it is used mostly as an installed app on an Android phone (~390px wide).

## Files

```
client/miniapps/<id>/
  manifest.json  what the app is and asks for (required): plain data, read without running it
  icon.svg       its icon's picture (required)
  index.ts       its code: defineMiniapp({ App, Widget?, badge?, liveIcon?, merge? }) (required)
  App.tsx        the app's screen (required)
  Widget.tsx     a small Home widget (optional)
  ...            anything else it needs (logic.ts, components)
```

The site reads only `manifest.json` and `icon.svg` (for the screen, the Store, Settings, Review).
The code (`index.ts` and everything it imports) is built into a script of its own and runs only
inside the app's frame (`client/build/miniappFrames.ts`).

### `manifest.json`

```json
{
  "id": "water",
  "name": "Water",
  "description": "Count glasses of water each day.",
  "about": ["A tap per glass.", "Your days at a glance."],
  "version": "1.0.0",
  "category": "health",
  "author": "Notebook",
  "permissions": {
    "app.storage": "Keeps how many glasses you drank each day.",
    "app.widget": "A Home card with today’s glasses.",
    "app.badge": "A dot when today is under eight glasses."
  },
  "dataUse": "The number of glasses per day. Nothing else.",
  "icon": { "background": "#2f7fd8", "gradient": ["#5fb0ff", "#2a6fd0"] },
  "widget": true,
  "badge": true,
  "liveIcon": false,
  "initialData": { "days": {} }
}
```

- `id` = the folder name. `name`: one or two short words (under the icon). `description`: one
  sentence. `about` (optional): points for its Store page.
- `version`: raise it with every change; a new version goes back to Review.
- `category`: `health`, `productivity`, `learning`, `insights`, `tools` or `fun`.
- `permissions`: everything it needs, each with the reason the reviewer and the Store show.
  Optional: `required` (above the normal tier, what it can't work without, asked at first
  launch) and `askWhenUsed` (asked only when a feature first uses it).
- `hosts`: only with `app.internet`, the host names it talks to (`["api.example.com"]`, lower
  case, no ports, at most 10). Review shows them with the permission and approves them with it;
  nothing else on the internet answers the app.
- `system: true` only for apps that come with the site (Storage, Settings).
- `icon`: `background` (a `#hex` colour, also `var(--icon-bg)` in `icon.svg`), optional
  `gradient` (two `#hex`), `color` (the picture's `currentColor`, default white), `fill`.
- `fullScreen` (optional), and `widget`, `badge`, `liveIcon`: whether its code has a `Widget`,
  `badge` or `liveIcon` (the site uses these flags; it never looks into the code).
- `initialData`: what the app starts with before anything is saved (`null` for none).

The site checks the manifest when it loads (`client/src/features/miniapp-host/registry.ts`) and
refuses a wrong one.

### `index.ts`

```ts
import { lazy } from 'react';
import { dayKey, defineMiniapp } from '@miniapp/sdk';

export interface WaterData {
  days: Record<string, number>;
}

export default defineMiniapp<WaterData>({
  App: lazy(() => import('./App')),
  Widget: lazy(() => import('./Widget')), // with "widget": true
  badge: (d, now) => ((d.days[dayKey(now)] ?? 0) < 8 ? 1 : 0), // with "badge": true
  // liveIcon: (d, now) => ({ background: '#...' }), // with "liveIcon": true
  // merge: (server, local) => ..., // optional, see "Data"
});
```

### `App.tsx`

A default-exported component. It is shown under a header with the app's icon and name and a way
back; render only the content. `Widget.tsx` is the same, but small: one or two lines and at most a
couple of buttons. It is shown in a card on Home (when "Widget on Home" is on) and, when added
with "+ Widget", in a frosted card on the miniapps screen: keep it readable on `bg-surface`.

```tsx
import { Button, dayKey, useAppData, useNow } from '@miniapp/sdk';
import type { WaterData } from './index';

export default function WaterApp() {
  const { data, update, isLoading } = useAppData<WaterData>();
  const today = dayKey(useNow());
  if (isLoading) return null;
  const n = data.days[today] ?? 0;
  return (
    <div className="space-y-4">
      <p className="font-serif text-[2rem] text-ink">{n} glasses</p>
      <Button
        variant="primary"
        onClick={() => update((d) => ({ ...d, days: { ...d.days, [today]: n + 1 } }))}
      >
        Add a glass
      </Button>
    </div>
  );
}
```

(Import types from `./index` only with `import type`, or keep them in a separate `logic.ts`, as
the `teeth` app does.)

## The toolkit: `@miniapp/sdk`

| Export                                                                                         | Needs                               | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineMiniapp(code)`                                                                          |                                     | Declares the app's code (`index.ts`'s default export).                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `useAppData<T>()`                                                                              | `app.storage`                       | `{ data, update, isLoading, isSaving, error }`: the app's own data, synced to the account. `update(fn)` changes it at once and saves it in the background. Without the permission: `initialData`, nothing saved.                                                                                                                                                                                                                                                                                                        |
| `useMiniapp()`                                                                                 |                                     | `{ definition, place, open, grants, reviewed, trial, opened, ask, close }`: `place` is `'app'` or `'widget'`; `open()` opens the app's screen (from a widget); `grants` is what it may do now (granted in review and allowed by the owner), `reviewed` what review granted; `trial` is a reviewer's trial run (nothing is saved); `opened` is what the site opened it for (`app:<id>`, and for Settings `ask:<id>:<p1>+<p2>` or `pick:<id>`), else null; `close` is set only for Settings opened on top of another app. |
| `usePermission(p)`                                                                             |                                     | Whether the app holds a permission, to leave out what it may not do.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `useAskPermission()`                                                                           |                                     | `ask(p \| p[])`: Settings opens on top, on those permissions; resolves `true` once all are allowed. Call it from a tap. Hooks below also ask by themselves, once per opening, when they need one.                                                                                                                                                                                                                                                                                                                       |
| `useView(name)`                                                                                |                                     | Names the part of the app on screen (`'stats'`), so time is recorded per part.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `useNow(everyMs?)`                                                                             |                                     | The current time, re-rendering each minute (and when the app comes back to the screen).                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `dayKey(date?, startHour?)`                                                                    |                                     | `YYYY-MM-DD` of a moment. With `startHour` 3, 00:00 to 02:59 still counts as the day before.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `addDays(key, n)`, `dateOf(key)`                                                               |                                     | Day arithmetic on `YYYY-MM-DD` keys.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Glyph`, `MiniappIconImage`, `MiniappManifest`, `MiniappPermission`, `MiniappCategory` (types) |                                     | A live icon's picture component; another app's icon (`<img src={icon.image}>`); the manifest; permission and category names.                                                                                                                                                                                                                                                                                                                                                                                            |
| `useStatusBarColor(colour)`                                                                    | `app.fullScreen`                    | Colours the phone's status bar while the component shows (for a full-screen app's coloured top).                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `useToast()`                                                                                   | `app.notify`                        | `toast({ message, tone?: 'error', action?: { label, onClick } })`.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `useAccountProfile()`                                                                          | `account.profile`                   | `{ data: { displayName, memberSince }, isLoading, error, denied }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `useMiniappList()`                                                                             | `system.apps`                       | Every miniapp: id, name, icon, `about` (its manifest summary), review status and versions, what it asked for and was granted, what the owner allowed (`consent`) and picked (`documentScope`), installed, on Home, has data; plus `canReview`.                                                                                                                                                                                                                                                                          |
| `useMiniappUsage({ from, to })`                                                                | `system.usage.miniapps`             | Time in the miniapps area by place (`screen`, `store`, `store:<id>`, `wallpaper`, `review`, `app:<id>`, `app:<id>:<view>`), per day (at most 400 days) and all time.                                                                                                                                                                                                                                                                                                                                                    |
| `useKernel()`                                                                                  | `kernel.appData`                    | `readAppData(id)`, `writeAppData(id, data, rev)`: any app's data.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `useAppFiles()`                                                                                | `app.files`                         | `{ files, used, allUsed, limits, upload(file), remove(id), urlOf(id, { thumb?, download? }), denied }`: the app's own files in Documents / AppData / <app id>. Uploads past the limits are refused.                                                                                                                                                                                                                                                                                                                     |
| `useStorageInfo()`                                                                             | `system.storage`                    | What miniapps keep: all together and each app's data and files, with the limits. Nothing outside miniapps.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `useDocuments()`                                                                               | `documents.read` or `documents.all` | `{ allowed, scope, pick(), request(), list(folderId?), urlOf(id, { thumb?, download? }) }`: with `documents.read` only what the owner picked in Settings (`pick()` opens the picker); with `documents.all` every own file. Read only, never managed folders. `list` asks first if needed. Meant for `askWhenUsed`.                                                                                                                                                                                                      |
| `useAppManager()`                                                                              | `kernel.apps`                       | `setInstalled(id, on)`, `setOnHome(id, on)`, `clearApp(id)` (data and files) for other apps; never itself or a system app's place.                                                                                                                                                                                                                                                                                                                                                                                      |
| `usePermissionManager()`                                                                       | `kernel.permissions`                | `setPermission(id, p, on)`, `setPermissions(id, { p: on })`, `setDocumentScope(id, { folders, files })`: the owner's answers for other apps (Settings). Never itself.                                                                                                                                                                                                                                                                                                                                                   |
| `useWallpaper()`                                                                               | `system.wallpaper`                  | `{ data: { current, items, legacy, limit }, choose(c), upload(file), remove(id), urlOf(id, { thumb? }), legacyUrl(v) }`, and `WALLPAPER_TEMPLATES`: the screen's wallpaper (the Wallpaper app).                                                                                                                                                                                                                                                                                                                         |
| `usePermissionInfo()`                                                                          |                                     | Every permission with its label, description and tier (`MiniappPermissionInfo`, `MiniappPermissionTier`).                                                                                                                                                                                                                                                                                                                                                                                                               |
| `useOpenPlace()`                                                                               |                                     | `go('home' \| 'store' \| 'wallpaper' \| 'review' \| 'app:<id>' \| 'store:<id>' \| 'info:<id>' \| 'review:<id>')`: sends the owner elsewhere in the miniapps area (nothing in a trial run).                                                                                                                                                                                                                                                                                                                              |
| `AppImage`, `useBlobUrl(src)`, `downloadFile(src)`                                             |                                     | Shows a picture from a source the hooks' `urlOf` gives (`<AppImage src={urlOf(id)} />`), a `blob:` address for one (`<video>`), or saves a file. The site reads the bytes for the app.                                                                                                                                                                                                                                                                                                                                  |
| `useBackToClose(open, onClose)`                                                                |                                     | The phone's Back closes something the app shows on top (a sheet, a page in a stack).                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `useInternet()`                                                                                | `app.internet`                      | `{ denied, hosts, request(url, { method?, headers?, body? }) }`: one HTTPS request to a host in the manifest's `hosts`, made by the site's server; resolves `{ status, ok, contentType, text, json() }` for any answer, rejects (`ApiError`) when refused or unreachable. Never in a trial run. Cache what you get in your data.                                                                                                                                                                                        |
| `ApiError`, `errorMessage(err)`                                                                |                                     | What toolkit calls reject with (`status`, `code`, `message`), and a sentence for the owner from any error.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `useConfirm()`, `formatBytes(n)`                                                               |                                     | The site's confirm dialog (`await confirm({ title, message, confirmLabel, danger })`); sizes as text.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Button`, `IconButton`, `Card`, `SectionLabel`, `cn`                                           |                                     | The site's button and card styles, a section heading, class joining.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

The `use...` hooks that reach beyond the app return `{ data, isLoading, error, denied }`; without
the permission they say `denied: true`; if review granted it but the owner hasn't allowed it,
Settings asks the owner once per opening. The server checks every permission again.

## Permissions

Like a phone's: an app gets only what it asks for **and** the owner grants. Four tiers:

| Tier      | Permission              | Allows                                                          |
| --------- | ----------------------- | --------------------------------------------------------------- |
| normal    | `app.storage`           | Its own data (`useAppData`). Badges and live icons need it too. |
| normal    | `app.widget`            | A widget on Home and on the miniapps screen.                    |
| normal    | `app.badge`             | A red badge on its icon.                                        |
| normal    | `app.liveIcon`          | An icon that follows its data.                                  |
| normal    | `app.fullScreen`        | `fullScreen` and `useStatusBarColor`.                           |
| normal    | `app.notify`            | `useToast`.                                                     |
| normal    | `app.internet`          | `useInternet`: only the `hosts` it lists, through the server.   |
| sensitive | `account.profile`       | The account's display name and since when it exists.            |
| sensitive | `app.files`             | Files of its own in Documents / AppData / <app id> (limits).    |
| sensitive | `documents.read`        | Only the folders and files the owner picks for it, read only.   |
| sensitive | `documents.all`         | Every own Documents file, read only. Special access: warned.    |
| system    | `system.apps`           | Which miniapps there are and which are on the account.          |
| system    | `system.usage.miniapps` | Time spent in the miniapps area, by app and part.               |
| system    | `system.storage`        | How much miniapps keep: each app's data and files, the limits.  |
| system    | `system.wallpaper`      | Set the screen's wallpaper, keep pictures for it.               |
| kernel    | `kernel.appData`        | Read and replace any app's data.                                |
| kernel    | `kernel.apps`           | Put other apps on the screen or off, delete their data/files.   |
| kernel    | `kernel.permissions`    | Other apps' answers and what each may read (Settings only).     |

### Asking the owner

As on a phone, a permission works only when review granted it **and**, above the normal tier, the
owner allowed it on their account. Asking is the Settings app's job: it opens on top of the app,
on just the permissions asked, with a switch each (off to start with), and closes back to the app.
Neither the app nor the site answers.

- **Normal** permissions come with the app: nothing to answer.
- **Needed to work** (`required`): asked when the app is opened, before it runs. Closed with one
  still off, the owner goes back to the screen; it asks again next time.
- **Asked at first launch** (every other one above normal, the default): on the same page.
- **Asked when used** (`askWhenUsed`): never at launch. The first time a feature uses the hook
  that needs it, Settings asks by itself (once per opening); or call `useAskPermission()` from a
  tap. Use it for what only one feature needs.
- **Files:** `documents.read` is answered by picking folders and files (`useDocuments().pick()`);
  `documents.all` is special access: Settings warns and makes the owner wait 10 seconds.

Answers are kept per account, can be changed in Settings (App info), and are forgotten when the
app is taken off the screen. A denied permission behaves as not granted: hooks say
`denied: true`. System apps hold what review granted without asking. Widgets of an app with
questions left show "Open <name> to finish setting it up" instead.

Ask for the least that works, and give a short, true reason for each (`permissions`). The list
and its labels are in `server/src/permissions.ts` (`MINIAPP_PERMISSIONS`); a new kind of access is
a new permission there plus a server route behind it, never a way around the toolkit.

### Review

A new app (or a new `version`, or one asking for more) waits in **Store → Review**, which only the
owner sees. Review shows the metadata, the permissions by tier with each reason, a trial run with
the permissions ticked (it reads saved data and saves nothing), the widget, a code report (files,
packages, toolkit used, checks for forbidden browser features, permissions used without asking, a
fingerprint of the source) and the stored data. Publishing puts it in the Store with what was
ticked; a changed app keeps running as approved until its update is decided. Taking an app out of
the Store hides it everywhere but keeps its data and place, so publishing it again brings it back
as it was.

Each miniapp runs in its own sandboxed frame, so its permissions hold even against an app that
tries to get round them: it can reach only what the site's bridge lets it, and the server checks
every permission again. What an app is allowed to read, it could still try to send away (by
loading another page in its own frame, which stops it): read the code of anything asking for more
than the normal tier.

## Badge

`badge(data, now)` (optional) puts a red badge on the icon: a number (things waiting), `true` (a
dot), or 0 / false / null for none. It is worked out from the app's saved data whenever the
miniapps screen shows (folders add up their apps' badges), in a hidden frame of the app's own, so
keep it quick and pure. Set `"badge": true` in the manifest. Badge only
what is actually due (Brush: brushes due today and not logged).

## Full screen

`"fullScreen": true` in the manifest (optional) shows the app's screen without the title bar and back link: the app
draws its own top from the very top of the page (clear the phone's status bar with `pt-safe`;
leave the page's 16px side margin with `-mx-4` for edge-to-edge colour). `useStatusBarColor(colour)`
colours the phone's status bar while the screen shows, so a coloured top reaches the very top;
it goes back to the site's colour afterwards. Brush uses both.

## Live icon

`liveIcon(data, now)` (optional, `"liveIcon": true`) changes the icon with the app's data: return
the parts to change (`glyph`, an SVG component drawn in place of `icon.svg`; `background`,
`gradient`, `color` as `#hex`; `fill`), or null for the usual icon. It runs in the app's hidden
frame, from the same data as the badge, so keep it quick and pure; the frame draws the glyph and
the site shows it as an image (no scripts, nothing loaded). `fill: true` draws it as a whole
picture, edge to edge, cut to the squircle. Brush uses both: Molar's face, in his current form
and mood, on that form's colour.

## Data

- Each app has **one** JSON value (the manifest's `initialData` shape), up to about 300 KB. It is saved to the
  owner's account and is the same on every device. Store what you need, not derived numbers
  (compute streaks and totals from the data).
- Always update with a function of the previous value: `update((d) => ({ ...d, x: d.x + 1 }))`.
  If another device saved meanwhile, the framework applies the same function again on top of
  that, so nothing is lost.
- Changes made offline are kept on the device (the site keeps them for the app) and saved when the connection returns. If the app
  can combine its data with newer data from another device (lists, day maps), give
  `merge(server, local)`; otherwise this device's data wins.
- If the shape must change later, keep reading the old shape (or add a `v` field and convert).
  Saved data stays even when the app is removed from the screen; the Store's "Delete data"
  erases it.
- Never put passwords or secrets in miniapp data: it is not encrypted.

## Checklist

1. Create the folder and files above: `manifest.json` with `version`, `category`, `author` and
   `permissions` (and `required` / `askWhenUsed` for what needs them, above the normal tier),
   `icon.svg`, and `index.ts`. Keep `widget`, `badge` and `liveIcon` true exactly when the code
   has them.
2. `npm run typecheck`, `npm run lint`, `npm run build` (from the repository root).
3. Open More → Miniapps → Store → Review, try it, grant its permissions and publish it.
4. In the Store, press **Get**, open the app and answer its permission sheet; tick "Widget on
   Home" if it has one. Try saying no to each optional permission: the app must still work.
5. Look at it at phone width (~390px) in dark and light mode.

## Existing miniapps

- `teeth` (**Brush**): morning and evening brushing, streaks, the last two weeks (tap a day to add
  or remove a forgotten brush), a month calendar behind "Show more" going back to the first log,
  and Molar the tooth. Molar grows with the streak through eight forms (`logic.ts` `STAGES`:
  Milk Tooth, Little Molar at 1 day, Molar 3, Athlete 7, Blazing 14, Royal 30, Golden 100,
  Diamond 365) and his face shows today (nine moods, including Worried when a 3+ day streak is at
  risk late in the evening and Frozen when only yesterday is missing). The streak flame changes
  colour at 3, 7, 14, 30, 100 and 365 days. The art is SVG built in `art.ts` from constants and
  shown by `Molar.tsx`. The screen is full screen and has its own light (default) and dark look, or follows the site (`theme.ts`, the button at the top right, saved in the app's data). It opens on a hero (`Hero.tsx`): the streak in big numbers over the current form's colour, and every form in a row to swipe through, forms not reached shown only as an outline; below it, cards for today, the streak badges (`Badges.tsx`, flames not reached greyed out) and the history. Live icon (form and mood), widget, badge for brushes due today.
- `speed-write` (**Speed write**): a typing trainer. A freshly generated text (`logic.ts` `generate`: sentence templates over word pools plus short lines, so it never repeats) fills in as you type; mistakes stay red until fixed. Options (saved in the app's data): 10/25/50/100 words, numbers, signs ($ € £ % & #), apostrophes, punctuation, capitals. Live wpm, accuracy and time, a result card (wpm, accuracy, raw, time, new best), stats, a trend line and recent runs (last 400 runs kept). Tab is a new text, Esc restarts. Stats and the trend are split All / Computer / Phone and by text length (10, 25, 50, 100 words; a run counts under the nearest length to its word count) (each run is tagged by the device it was typed on, from `device.ts`; runs from before the split show under All only). Any run can be deleted (right click, long press or the three dots, with Undo; deleted times are kept in `gone` so merging devices cannot bring them back); "See all text" lists the latest 30. Home widget.
- `miniapp-time` (**My Miniapps Time**, system tier: `system.usage.miniapps` (required), `system.apps`, plus `app.storage` for the period last picked and `app.widget`): time spent in the miniapps area for today, the last 7 or 30 days or all time (`logic.ts` adds places up by app and part). Apps largest first, each with its icon, a share bar, how often it was opened and, opened, its parts (its screen, named views such as Speed write's `runs`, its Store page, Review); time around the apps (the miniapps screen, Store, wallpaper, Review); the last 14 days as bars (tap a bar for its numbers) or a table. Home widget: today's time and the app most used.
- `storage` (**Storage**, system app: `system.storage`, `system.apps`): what miniapps keep, and nothing outside them (Documents shows its own storage). The total, all apps' files against the shared limit, each app with its data and files against its own limits (tap one for its Store page), the wallpaper's pictures, and the limits. Reads only; no kernel access.
- `store` (**Store**, system app: `system.apps`, `kernel.apps`, `app.notify`): every app approved in Review in three groups (available, on your screen, system apps); each app's page (`?open=app:<id>`) with Get/Open/Remove, the widget on Home, about, what it may do (read only, with "Manage in Settings") and Delete data. Reviewers get a way into Review.
- `wallpaper` (**Wallpaper**, system app: `system.wallpaper`, `app.notify`): built-in backgrounds and up to 15 pictures of one's own, through `useWallpaper`.
- `crypto` (**Crypto**, 1.0.0: `app.storage`, `app.internet` for `pro-api.coinmarketcap.com`, `app.widget`, `app.notify`): Litecoin, Solana and Gram (TON), with Bitcoin's price for reference, in USD with buy and sell fees (a percentage per coin). **Now**: per coin, positions of buys (date, price per coin, and either dollars spent or coins received, the fee at the time); each position, coin and the total valued at the live price with the sell fee taken off. **What if**: per coin, an amount to put in, the price to buy at (the live one by default) and a price it could reach, or "What I hold" to start from the positions; then "All together": every coin up or down by the same share (a slider from -90% to +300%, steps, a chart and the break-even move). Prices come from CoinMarketCap's `/v2/simple/price` with the owner's API key (saved in Settings, kept in the app's data): all four coins in one call (1 credit), refreshed while the app is open when older than 5 minutes, and shared by devices through the data; if CoinMarketCap refuses several ids at once, one call per coin every 15 minutes. Credits are counted per month; past 12,000 of the free 15,000 nothing refreshes by itself. Coins are looked up by CoinMarketCap id (changeable in Settings, with the name CoinMarketCap gives shown to check). `logic.ts` has the math and reads CoinMarketCap's answers, `prices.ts` the refreshing. Home widget: the total if sold now and the profit or loss, at the last prices (it never asks CoinMarketCap).
- `permission-lab` (**Permission Lab**, a test app, 1.2.0): asks for every permission a miniapp may ask for (required, at launch, when used, special; not kernel ones, which are system apps' only) with Ask and Try for each, to see each request. Changes and deletes nothing.
- `settings` (**Settings**, system app, 1.3.0: `account.profile`, `system.apps`, `system.storage`, `system.usage.miniapps`, `kernel.apps`, `kernel.permissions`, `documents.all` (to browse when picking), `app.notify`, and `kernel.appData` only to show an app's data, read only): a phone's settings, and where permission requests open (`AskPage.tsx`: the request page, the file picker, the 10-second special-access warning). Profile, Apps (on the screen, system apps, the rest; each app's Miniapp info page (`AppPage.tsx`): Open, Remove or Add, Clear data, storage, time used, Store page, its permissions with a switch each for the owner's answer and the picked files with Change; Storage and data shows the saved data itself, read only), Storage (what miniapps keep) at a glance, Permissions (each by tier, with the apps holding it), Wallpaper, Store, About. Pages are a stack; Back closes the top one (`useBackToClose`). Opened with `opened` = `app:<id>` (holding an app on the screen, Miniapp info), that app's page is the first screen and Back leaves Settings. `nav.tsx` has the rows and groups, `logic.ts` small helpers.
