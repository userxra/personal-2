# Miniapps: system apps

System apps are the phone's preinstalled apps: real miniapps (reviewed, only the toolkit, an icon),
that come with the site. They are not kernel apps: those have no icon and are never reviewed
([KERNEL.md](KERNEL.md)).

`system: true` in a manifest (only for apps that come with the site: Settings, Storage, Store,
Wallpaper). Once published, the catalog entry carries `system`; `getState` puts it on every
account, it can't be removed (409 `MINIAPP_SYSTEM`) and the Store lists it apart (decision 38). It
still needs Review like any app, and only granted permissions work. The owner isn't asked about a
system app's permissions.

| App         | Permissions                                                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings`  | `account.profile`, `system.apps`, `system.storage`, `system.usage.miniapps`, `kernel.apps`, `kernel.permissions` (answers requests), `kernel.appData` (reads only), `documents.all` (browses folders when picking), `app.notify` |
| `storage`   | `system.storage`, `system.apps` (reads only, no kernel access; only what miniapps keep)                                                                                                                                          |
| `store`     | `system.apps`, `kernel.apps` (get, remove, widget on Home, delete data), `app.notify`                                                                                                                                            |
| `wallpaper` | `system.wallpaper`, `app.notify`                                                                                                                                                                                                 |

Bootstrap: until the Store is published, a reviewer reaches Review from its icon on the screen,
shown (with a count) whenever an app waits for a decision. Without Settings published, apps can't
ask for anything above the normal tier.

The test app `permission-lab` (not a system app) asks for every permission (required, at
launch, when used, kernel and special ones) with Ask and Try buttons, to see how each request
looks. It never changes or deletes anything.

## Making an app a system app

Only for apps that come with the site and that every account needs. Set `system: true` in its
manifest, raise its `version`, and publish it in Review with the permissions it needs; add it to
the table above. It then can't be removed and is never asked for consent, so think twice before
granting it anything above the system tier. A system app still uses only `@miniapp/sdk`.
