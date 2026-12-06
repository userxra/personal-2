# Storage: files, folders, limits

Where stored bytes live, who manages them, and every limit on them. Read this before touching
uploads, folders, quotas or anything that stores files.

## Where things are

| What                     | Where                                                                            | Through                                            |
| ------------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| A file's record          | Firestore `users/{uid}/documents/{id}` (`name`, `mime`, `size`, `folderId`...)   | `data/documentRepo.ts`                             |
| A file's bytes           | Cloud Storage `users/{uid}/documents/{id}/file` (+ `thumb.webp` for pictures)    | `data/storage.ts`, only via `documentService`      |
| Folders                  | Firestore `users/{uid}/documentFolders/{id}` (`name`, `parentId`, `reservedFor`) | `data/folderRepo.ts`                               |
| Vault files              | Storage `users/{uid}/vault/{id}.bin`, ciphertext only                            | `vaultService` (apart from everything here)        |
| Miniapp data (JSON)      | Firestore `users/{uid}/miniapps/{appId}` (`json`, up to 300 KB)                  | `miniappService`                                   |
| Legacy wallpaper picture | Storage, path in `meta/miniapps.wallpaperPath`                                   | `miniappService` (kept until the owner deletes it) |

Files are only ever written by `documentService.uploadDocument` and deleted by
`removeStoredDocument`. Entry attachments, miniapp files and wallpaper pictures are ordinary
Documents files in managed folders; there is no second file store.

## Managed folders

A folder with `reservedFor` is made and owned by a feature, not by the owner. Keys:

| Key                         | Folder                                          | Kind      |
| --------------------------- | ----------------------------------------------- | --------- |
| `entries`, `entries:<kind>` | Entries, Entries / Journal (Writing, Ideas)     | container |
| `<kind>:<entryId>`          | one entry's attachments (named by the entry id) | owner     |
| `miniapps`                  | AppData (id `miniapps-root`; was "Miniapps")    | container |
| `miniapps:<appId>`          | one app's files (id `miniapps-app-<appId>`)     | owner     |

Rules (`permissions.ts`: `folderChangeAllowed`, `fileChangeAllowed`, `isOwnerFolder`), enforced
by `documentService` and `folderService`:

- Documents can't rename, move or delete a managed folder, or create, upload or move anything
  into one (409 `FOLDER_MANAGED`).
- Files directly in an owner folder can't be renamed, moved or deleted from Documents (409
  `FILE_MANAGED`); starring and tags are fine.
- Only the owning service passes `managed: true` (`entryAttachmentService`,
  `miniappFileService`), and it may touch only its own folder (`entryMayManageFile`,
  `miniappMayManageFile`).
- Folders are found by `reservedFor` (one equality query) and made with deterministic ids by
  `reservedFolders.ts#ensureReserved`, never found by name.
- Deleting an entry releases its folder (`reservedFor: null`, its files become the owner's own)
  or deletes it with its files, as the owner chose.
- Managed folders always come after the owner's own folders in lists and sorts (server
  `listFolders`, client `folderTree.ts` `managedLast`), without a separate group.
- How a feature stores files through Documents, step by step: [DOCUMENTS_API.md](DOCUMENTS_API.md).
- The client shows managed items in the `managed` colour with who manages them
  (`features/documents/folderTree.ts`: `managerOf`, `fileManager`).

## Areas and allowances

`storageUsageService.scanFiles` puts every file in one area, by the nearest owner folder above it:

- `entries`: in an entry's folder;
- `miniapps`: in a miniapp's folder;
- `documents`: everything else, the owner's own files (including a released entry folder, and
  files left in a container folder from before it was adopted).

| Limit                                   | Value                                | Where it is set                                   | Checked in                         |
| --------------------------------------- | ------------------------------------ | ------------------------------------------------- | ---------------------------------- |
| Own files in Documents, per account     | superadmin 5 GB; admin and user 1 GB | `STORAGE_QUOTAS` in `permissions.ts`              | `uploadDocument` → `reserveUpload` |
| Entry attachments together, per account | superadmin 5 GB; admin and user 1 GB | `STORAGE_QUOTAS` (`entries`)                      | same                               |
| One entry                               | 200 files, 500 MB                    | `entryAttachmentService` `MAX_FILES`, `MAX_BYTES` | `attachFile`                       |
| One file in Documents or an entry       | 25 MB                                | `middleware/upload.ts` `MAX_DOCUMENT_BYTES`       | multer                             |
| One miniapp                             | 200 files, 50 MB, 10 MB a file       | `miniappFileService` `LIMITS`                     | `uploadFile`                       |
| All miniapps together                   | 200 MB                               | `LIMITS.allBytes`                                 | `uploadFile`                       |
| Wallpaper pictures                      | 15 (the legacy picture counts)       | `miniappService` `MAX_WALLPAPERS`                 | `uploadWallpaper`                  |
| One miniapp's saved data (JSON)         | 300 KB                               | `miniappService` `MAX_JSON`                       | `putData`                          |

- The role comes from the verified access token (`ctx.role`); a missing or unknown role gets the
  smallest allowance (`storageQuota`). Nobody can raise their own allowance.
- Past the allowance an upload gets 413 `STORAGE_FULL` with `{ used, quota }`. Nothing already
  stored is ever deleted or blocked: a released entry folder may put the owner over, and only new
  uploads wait.
- Use per area is cached in memory for 10 minutes per user (one server process on Render).
  Uploads add to it; every delete (`removeStoredDocument`) and release forgets it, so it can be
  high for a moment, never low. Two uploads at once each hold their room (`reserveUpload`).
- Counting costs one small read per file (`documentRepo.listSizes`, `select()`), shared by
  `folderSizes` and `documentStorage`. The gateway's `storageInfo` counts only the miniapps'
  folders (`miniappFileService.usageByApp`). No composite index.
- To change an allowance, change `STORAGE_QUOTAS` (and this table); the tests set it lower
  themselves (`server/test/storage.test.ts`).

## What the owner sees

- Documents: a storage meter at the bottom (own files against the allowance, from
  `GET /api/documents/folders/sizes` → `own`) that opens `/documents/storage`.
- `/documents/storage` (`features/documents/StoragePage.tsx`, `GET /api/documents/storage`): the
  total and what is left, own files by type, folder by folder (`?in=<folder id>` walks down, Back
  walks up), the 25 largest files (each opens in Documents), and the managed areas with their
  own limits. Managed folders never appear in its folder list.
- The client checks the room before sending an upload (`DocumentsView.startUpload`), but the
  server's check is the one that counts.
- Miniapps: the Storage app (`system.storage`) and Settings show what miniapps keep, and only
  that (each app's data and files against its limits, all apps' files against theirs, the
  wallpaper's pictures), through the gateway (`storageInfo`). Documents' own storage stays in
  Documents: miniapps never see it. With `documents.read` (asked when used), an app may list and
  open only the folders and files the owner picked for it in Settings; with `documents.all`
  (special access, warned about) all of the owner's own files. Read only, never managed folders.
- Wallpaper pictures are kept and deleted only by the Wallpaper app (`system.wallpaper`,
  gateway `wallpaper/pictures`); the site only reads them to draw the screen.
