# API reference

Every route the server has, who may call it and where its logic lives. The browser calls only
`/api` (through `client/src/lib/apiFetch.ts`); nothing else in the client talks to the server, and
nothing talks to Firebase but `server/src/data/`.

**Before adding or changing a route, read "Rules for routes" at the end.** If something you need
has no route (or no miniapp permission), say so to the owner and propose one; don't reach around
the API.

## Conventions

- **Auth:** httpOnly cookies. A short access JWT (path `/`) and a single-use, rotated refresh JWT
  (path `/api/auth`). `authenticate` (`middleware/auth.ts`) reads the access token without a
  database read and sets `req.user = { id, role }`. `apiFetch` refreshes once on a 401.
- **Authorization:** only in `server/src/permissions.ts`. Routes use
  `requirePermission(...)` (roles: `user`, `admin`, `superadmin`); everything under a user's own
  data needs `content:manage-own`. Data is always under `users/{uid}`, so no route can reach
  another person's content.
- **Sandboxed pages:** any request with `Origin: null` (a sandboxed frame, such as a miniapp's)
  is refused with 403 `OPAQUE_ORIGIN` before any route (`middleware/originGuard.ts`, decision 51).
- **Validation:** every body, query and params goes through zod (`middleware/validate.ts`).
- **Errors:** `{ "error": { "code": "SOME_CODE", "message": "...", "details"?: {...} } }` with an
  HTTP status (`lib/errors.ts`: `AppError`, `notFound`, `badRequest`, `conflict`, `forbidden`).
  The client shows `message`; code branches on `code`.
- **Context:** routes build a `Ctx` with `ctxOf(req)` (`services/context.ts`): `userId`, `role`,
  `clientId` (header `X-Client-Id`, so a tab ignores its own realtime echo) and `localDate`
  (header `X-Local-Date`). Services take a `Ctx`, never Express objects.
- **Realtime:** services call `notifyChange(ctx, entity, id)`; `GET /api/events` streams it (SSE).
- **Rate limits** (`middleware/rateLimit.ts`): all of `/api` 300 a minute; auth 20 per 15 min;
  vault unlock 20 per 15 min; entry PIN 30 per 15 min; Documents uploads 200 an hour; entry
  attachments and miniapp files have their own hourly limits.
- **Types:** request and response shapes are in `shared/types.d.ts`.

## Routes

Prefixes are mounted in `server/src/routes/index.ts`. "own" = `authenticate` +
`content:manage-own`.

### Account and people

| Route                                                                                                             | Who                           | Service                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------- |
| `POST /api/auth/{register,login,refresh,logout,password}`, `GET/PATCH /api/auth/me`                               | public / signed in            | `authService`                                                                       |
| `GET /api/users`, `PATCH /api/users/:id`                                                                          | `users:read` / `users:update` | `userService`                                                                       |
| `GET /api/me/{home,prefs,search,profile,usage}`, `PATCH /api/me/prefs`, `POST /api/me/{activity,profile/recount}` | own                           | `homeService`, `prefsService`, `searchService`, `profileService`, `activityService` |
| `GET /api/events`                                                                                                 | signed in                     | SSE stream                                                                          |
| `GET /api/health`                                                                                                 | public                        |                                                                                     |

Registration is closed unless `ALLOW_REGISTRATION=true`. Changing roles follows
`canModifyUser` (nobody changes their own role; only a superadmin grants admin).

### Writing and knowledge (own)

| Route                                                                                                              | Notes                                                     |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `/api/{journal,writing,notes}`: `GET /`, `GET /tags`, `GET /topics`, `POST /`, `GET/PATCH/DELETE /:id`             | `entryService`; `PATCH` needs `rev` (409 `EDIT_CONFLICT`) |
| `.../:id/versions` (GET, POST), `.../:id/{lock,reseal,unlock}` (POST)                                              | versions; locked (encrypted) entries                      |
| `.../:id/attachments`: `GET`, `POST` (multipart `file`), `DELETE /:fileId`; `DELETE /:id?attachments=keep\|delete` | `entryAttachmentService` (see STORAGE.md)                 |
| `/api/entry-lock/{key,devices,unlock,legacy}`                                                                      | PIN devices for locked entries (decision 28)              |
| `/api/versions/:id` (`entries.routes.ts`), `/api/reviews/:week`, `/api/moments` (`reflect.routes.ts`)              | `versionService`, `reviewService`, `momentService`        |
| `/api/links`: `GET /`, `POST /`, `POST /remove`                                                                    | links between any two items                               |
| `/api/inbox`: `POST /capture`, `GET /`, `POST /:id/convert`, `DELETE /:id`                                         | Quick Capture (`captureService`)                          |
| `/api/books`, `/api/books/:id/quotes/:quoteId/note`                                                                | Library                                                   |

### Tasks and money (own)

`/api/tasks` (`GET /open`, `GET /done`, CRUD), `/api/projects` (CRUD, `GET /task-counts`,
`GET /:id/tasks`), `/api/income` and `/api/expenses` (CRUD, `GET /summary`),
`/api/subscriptions` (CRUD, `POST /:id/payments`), `/api/money-ideas` (CRUD,
`POST /:id/project`). Amounts are integer minor units per currency, never converted.

### Documents (own)

All in `documents.routes.ts`; logic in `documentService`, `folderService`,
`storageUsageService`. Managed folders and allowances: [STORAGE.md](STORAGE.md).

| Route                                     | Does                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET /api/documents`                      | Files: `folderId` (`root`), `q`, `favorite`, `tag`, cursor paging                           |
| `POST /api/documents`                     | Upload (multipart `file`, optional `folderId`). 413 `STORAGE_FULL` past the allowance       |
| `GET/PATCH/DELETE /api/documents/:id`     | One file. Rename/move/delete refused in a managed owner folder (409 `FILE_MANAGED`)         |
| `GET /api/documents/:id/file\|thumb`      | The bytes (byte ranges; `?download=1`)                                                      |
| `GET/POST /api/documents/folders`         | All folders; create (not inside a managed folder: 409 `FOLDER_MANAGED`)                     |
| `PATCH/DELETE /api/documents/folders/:id` | Rename/move; delete (`?contents=move\|delete`, 409 `FOLDER_NOT_EMPTY`). Not managed folders |
| `GET /api/documents/folders/sizes`        | Bytes per folder (every level), total, and `own` (own files against the allowance)          |
| `POST /api/documents/folders/usage`       | What a delete would remove                                                                  |
| `POST /api/documents/move`, `/delete`     | Bulk move / delete                                                                          |
| `GET /api/documents/storage`              | The storage page: own files by folder, type, the largest, and the managed areas             |

### Vault (own)

`/api/vault/{meta,reset,items,items/:id,files/:id}`. Everything stored is ciphertext made in the
browser (`client/src/lib/vaultCrypto.ts`). The server never sees, logs or indexes plaintext.

### Miniapps

All in `miniapps.routes.ts`. The full model (permissions, gateway, review, system apps):
[miniapps/README.md](miniapps/README.md). Kernel apps (`launcher`, `system-ui`) call the gateway with their own id and hold
every permission (`kernelAppMay`); review, install and consent refuse their ids (400), and no
miniapp can manage them (403).

| Route                                                          | Who / permission                      | Does                                            |
| -------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| `GET /api/miniapps`                                            | own                                   | State: installs, settings, catalog, `canReview` |
| `PUT /api/miniapps/apps/:appId`                                | own (`onHome` needs `app.widget`)     | On the screen or not, on Home or not            |
| `PUT /api/miniapps/order`, `PUT /api/miniapps/layout`          | own                                   | Arrangement of the miniapps screen              |
| `GET/PUT /api/miniapps/apps/:appId/data`                       | app granted `app.storage`             | The app's one JSON value (`rev` checked)        |
| `DELETE /api/miniapps/apps/:appId/data`                        | own                                   | The owner's "Delete data" (data and files)      |
| `GET /api/miniapps/wallpapers/:id/file\|thumb`                 | own                                   | A wallpaper picture, for the screen to draw     |
| `GET /api/miniapps/wallpaper/:version`                         | own                                   | The one picture from before (legacy)            |
| `GET /api/miniapps/permissions`                                | own                                   | Tiers and every permission, with labels         |
| `GET /api/miniapps/review`, `POST /api/miniapps/review/:appId` | `miniapps:review` (admin, superadmin) | Review: publish with grants, reject, take out   |
| `/api/miniapps/apps/:appId/gateway/*`                          | the calling app's grants, see below   | Everything beyond an app's own data             |

Gateway routes (`miniappGatewayService`), each behind one permission; the app must be published,
granted it, on the owner's screen (system apps always are) and, above the normal tier, allowed by
the owner (403 `MINIAPP_CONSENT` otherwise; miniapps/PERMISSIONS.md, "The owner's consent"). `?preview=1`: a reviewer's trial
run, reads only.

| Gateway route                                                                                                                                                                                 | Permission                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `GET profile`                                                                                                                                                                                 | `account.profile`                   |
| `GET apps`                                                                                                                                                                                    | `system.apps`                       |
| `GET usage/miniapps?from&to`                                                                                                                                                                  | `system.usage.miniapps`             |
| `GET storage` (what miniapps keep, nothing else)                                                                                                                                              | `system.storage`                    |
| `GET documents?folder=`, `GET documents/:fileId/file\|thumb` (picked, or all own files with `documents.all`; read only)                                                                       | `documents.read` or `documents.all` |
| `GET files`, `POST files`, `GET files/:fileId/file\|thumb`, `DELETE files/:fileId`                                                                                                            | `app.files`                         |
| `GET/PUT data/:otherId`                                                                                                                                                                       | `kernel.appData`                    |
| `PUT apps/:otherId` (`{enabled?, onHome?}`), `DELETE apps/:otherId/data`                                                                                                                      | `kernel.apps`                       |
| `PUT apps/:otherId/permissions` (`{consent}`), `PUT apps/:otherId/documents` (`{folders, files}`)                                                                                             | `kernel.permissions`                |
| `GET/PUT wallpaper`, `POST wallpaper/pictures`, `DELETE wallpaper/pictures/:id`, `GET wallpaper/pictures/:id/file\|thumb`, `GET wallpaper/legacy/:version`                                    | `system.wallpaper`                  |
| `POST internet` (`{url, method?, headers?, body?}`: one HTTPS request to a host approved for the app, answered `{status, contentType, body}`; 60 a minute; never a trial run or a kernel app) | `app.internet`                      |

## Rules for routes

1. Route file: zod-validate everything, `authenticate` + `requirePermission`, call one service,
   return JSON. No business logic, no Firestore.
2. Service: the logic, with a `Ctx`. Any "may this happen?" question is a function in
   `permissions.ts`, not an inline role or flag check.
3. Data: only `data/*Repo.ts` touch Firestore and Storage. A new or changed repo function is
   mirrored in the test fakes (`server/test/memory.ts`, `memory3.ts`).
4. Firestore: under `users/{uid}`, single-field queries only (no composite indexes), few reads
   (`select()`, running totals in `meta/*`).
5. Files go through `documentService.uploadDocument` (it applies the managed-folder rules and the
   storage allowance); never write to Storage from a new place.
6. Types in `shared/types.d.ts`; a test in `server/test/` for the new behaviour; the route added
   to this file.
7. A route meant for miniapps is a gateway route behind a permission (miniapps/PERMISSIONS.md, "Adding a
   capability"). Ask the owner before adding one.
