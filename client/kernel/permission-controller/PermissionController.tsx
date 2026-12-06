import { SettingsLayer, usePermissionQueue } from '@miniapp/kernel';

/**
 * Android's PermissionController, here: every request for the owner's answer (an app asking for
 * a permission, its first-launch questions, choosing files it may read) waits in one queue, and
 * this shows Settings on top for the first one. Settings answers, with the owner, through its own
 * permission (`kernel.permissions`); closing it settles the request, and the app that asked
 * reads the answer from the miniapps state. Neither the app nor the site answers.
 */
export default function PermissionController() {
  const { top, settle } = usePermissionQueue();
  if (!top) return null;
  return <SettingsLayer key={top.opened} opened={top.opened} onClose={settle} />;
}
