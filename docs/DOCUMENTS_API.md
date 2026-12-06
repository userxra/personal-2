# Documents API: using Documents from anywhere

How to read and store files through Documents: from the browser (the owner's own files), from
another feature on the server (entry attachments, miniapp files), from a miniapp (through the
toolkit), or from somewhere outside the site. Limits and areas are listed in
[STORAGE.md](STORAGE.md); every route in [API.md](API.md).

## The one rule

**All file bytes go through `documentService.uploadDocument` and are removed by
`removeStoredDocument`** (`server/src/services/documentService.ts`). There is no second file
store: entry attachments, miniapp files and wallpaper pictures are ordinary Documents files in
managed folders. Nothing writes to Cloud Storage directly, and nothing outside `server/src/data/`
talks to Firebase.

## The model

| Thing  | Stored                                                                                                      | Type (`shared/types.d.ts`) |
| ------ | ----------------------------------------------------------------------------------------------------------- | -------------------------- |
| File   | Firestore `users/{uid}/documents/{id}`; bytes in Storage `users/{uid}/documents/{id}/file` (+ `thumb.webp`) | `DocumentFile`             |
| Folder | Firestore `users/{uid}/documentFolders/{id}` (`name`, `parentId`, `reservedFor`)                            | `DocumentFolder`           |

- `folderId: null` is the top level ("My files").
- Pictures are resized and re-encoded, metadata such as location removed, with a thumbnail
  (`imageService`).
- Search is by `searchTerms` with `array-contains` (single-field queries only, no composite
  index).
- `reservedFor` marks a **managed folder**: made and owned by a feature, not by the owner.

## From the browser (the site's own code)

`client/src/features/documents/api.ts` (TanStack Query, through `apiFetch`):

| Need                    | Use                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Upload a file           | `uploadDocument(file, folderId)` (multipart `POST /api/documents`)                                                                    |
| List a folder           | `useFolderDocuments(folderId, enabled)`; recent, starred, search: `useRecentDocuments`, `useStarredDocuments`, `useDocumentSearch(q)` |
| All folders             | `useFolders()` (own folders first, managed folders last, each by name)                                                                |
| One file, its bytes     | `useDocument(id)`, `fileUrl(id, { thumb?, download? })`                                                                               |
| Rename, move, delete    | `useUpdateDocument`, `useMoveItems`, `useDeleteItems`, `useDeleteDocument`                                                            |
| Folders                 | `useCreateFolder`, `useUpdateFolder`, `useDeleteFolder`, `folderUsage(ids)`                                                           |
| Sizes and the allowance | `useFolderSizes()` (`own`), `useDocumentStorage()`                                                                                    |
| Let the owner pick      | `<FilePicker>` (`features/documents/FilePicker.tsx`, used by the entry editor)                                                        |
| Tree helpers            | `features/documents/folderTree.ts`: `buildTree`, `sortFolders`, `managerOf`, `isManaged`                                              |

Folders a feature manages always sort after the owner's own (`managedLast` in `folderTree.ts`,
and `listFolders` on the server): only the order, they aren't shown apart.

## From the server (another feature)

A feature that keeps files for something (an entry, an app) does what `entryAttachmentService`
and `miniappFileService` do:

1. **Pick a key** for its folders, `reservedFor`: a container for the feature (`miniapps`) and
   one owner folder per thing (`miniapps:<appId>`, `<kind>:<entryId>`). Register the kind in
   `permissions.ts` (the managed-folder rules: `CONTAINER_KEYS`, `isOwnerFolder`,
   `folderChangeAllowed`, `fileChangeAllowed`) and in `managerOf` in `documentService.ts` and
   `client/src/features/documents/folderTree.ts` (who manages it, as shown to the owner).
2. **Make the folder** with `ensureReserved(uid, { key, id, parentId, name, adopt })`
   (`services/reservedFolders.ts`): found by key with one equality query, never by name, made with
   a deterministic `id` (two racing uploads make one folder). `adopt` takes over a hand-made
   folder of the same name; otherwise a clash gets "Name (2)".
3. **Upload** with
   `uploadDocument(ctx, file, { folderId: folder.id, managed: true, quota? })`. `managed: true`
   is what lets a feature write into its managed folder (Documents itself can't); `quota` says
   which allowance it counts against (`entries`, or none for features with their own limits,
   like miniapps). Check your own limits before (`miniappFileService` `LIMITS`).
4. **Read and delete only your own**: check a file is directly in your folder
   (`entryMayManageFile`, `miniappMayManageFile` in `permissions.ts`), answer 404 for anything
   else (so ids can't be probed), open with `openDocument`, delete with `removeStoredDocument`.
5. `notifyChange(ctx, '<entity>')` after a change, so other tabs refresh.
6. Add the area and its limits to [STORAGE.md](STORAGE.md), the routes to [API.md](API.md), tests
   with the fakes (`server/test/memory.ts`).

Renaming a managed folder's default name: change the name passed to `ensureReserved` and add the
old name to `RENAMED` in `reservedFolders.ts`; existing folders are renamed the next time folders
are listed (`renameOldDefaults`). That is how "Miniapps" became "AppData".

### The managed folders today

| Key                         | Folder in Documents                         | Made by                  |
| --------------------------- | ------------------------------------------- | ------------------------ |
| `entries`, `entries:<kind>` | Entries, Entries / Journal (Writing...)     | `entryAttachmentService` |
| `<kind>:<entryId>`          | one entry's attachments                     | `entryAttachmentService` |
| `miniapps`                  | AppData (id `miniapps-root`)                | `miniappFileService`     |
| `miniapps:<appId>`          | AppData / <app id> (id `miniapps-app-<id>`) | `miniappFileService`     |

The keys stay `miniapps...` (they are ids, not names, and renaming them would mean migrating
data); only the shown name is AppData.

## From a miniapp

Never directly: only through `@miniapp/sdk`, behind permissions
([miniapps/PERMISSIONS.md](miniapps/PERMISSIONS.md)):

- `useAppFiles()` (`app.files`): its own folder, Documents › AppData › <app id>, within limits.
- `useDocuments()` (`documents.read`: only what the owner picks in Settings; `documents.all`:
  every own file, special access): read only, never managed folders or the vault.

## From outside the site

The API is the site's own, for the owner's signed-in browser: auth is two httpOnly cookies (a
short access token and a rotated refresh token, `/api/auth`), not API keys. A script or another
app can use it by signing in with `POST /api/auth/login` and keeping the cookies (refreshing with
`POST /api/auth/refresh` on a 401), then calling the routes above, for example
`POST /api/documents` (multipart `file`, optional `folderId`) or `GET /api/documents/:id/file`.
Mind the rate limits (uploads 200 an hour) and the allowance (413 `STORAGE_FULL`).

There is no token-based access for other services; adding one (scoped tokens, revocation, its
own rate limits) is an architecture change: ask the owner first.

## Errors you will meet

| Code                 | When                                                             |
| -------------------- | ---------------------------------------------------------------- |
| `STORAGE_FULL` 413   | past the allowance, with `{ used, quota }`                       |
| `FOLDER_MANAGED` 409 | Documents changing or adding into a managed folder               |
| `FILE_MANAGED` 409   | Documents renaming, moving or deleting a file in an owner folder |
| `FOLDER_NOT_EMPTY`   | deleting a folder without saying what to do with its contents    |
| `FOLDER_NAME_TAKEN`  | a folder of that name is already there                           |
