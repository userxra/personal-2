import type { MiniappData, MiniappPermission, MiniappUsage } from '../../../shared/types.js';
import * as repo from '../data/miniappRepo.js';
import * as users from '../data/userRepo.js';
import { AppError, notFound } from '../lib/errors.js';
import type { Ctx } from './context.js';
import { miniappUsage } from './activityService.js';
import { getData, putData } from './miniappService.js';
import { catalog, requireGrant } from './miniappReviewService.js';

/**
 * Everything a miniapp can reach beyond its own data, each behind one permission. `appId` is the
 * app asking (the toolkit sends its own id; an app can't choose it). The owner must have the app
 * on their account. A reviewer trying an app in Review (`preview`) may read with whatever the
 * app asks for, before anything is granted, but never write.
 */
export interface Caller {
  appId: string;
  /** A reviewer's trial run (reads only). */
  preview: boolean;
}

async function allow(ctx: Ctx, caller: Caller, permission: MiniappPermission, write = false) {
  if (caller.preview) {
    if (write)
      throw new AppError(403, 'MINIAPP_PREVIEW', 'A trial run in Review never changes anything');
    return;
  }
  await requireGrant(caller.appId, permission);
  const install = await repo.get(ctx.userId, caller.appId);
  if (!install?.enabled)
    throw new AppError(403, 'MINIAPP_NOT_INSTALLED', 'This miniapp isn’t on your screen');
}

/** `account.profile` */
export async function profile(ctx: Ctx, caller: Caller) {
  await allow(ctx, caller, 'account.profile');
  const user = await users.findById(ctx.userId);
  if (!user) throw notFound('No such account');
  return { displayName: user.displayName, memberSince: user.createdAt };
}

/** `system.apps`: what was reviewed, and what is on this account (ids; names are in the app). */
export async function apps(ctx: Ctx, caller: Caller) {
  await allow(ctx, caller, 'system.apps');
  const [reviewed, installed] = await Promise.all([catalog(), repo.listApps(ctx.userId)]);
  return {
    apps: [...new Set([...Object.keys(reviewed), ...installed.map((a) => a.id)])].map((id) => {
      const mine = installed.find((a) => a.id === id);
      return {
        id,
        status: reviewed[id]?.status ?? null,
        installed: !!mine?.enabled,
        hasData: !!mine?.hasData,
      };
    }),
  };
}

/** `system.usage.miniapps` */
export async function usage(
  ctx: Ctx,
  caller: Caller,
  from: string,
  to: string,
): Promise<MiniappUsage> {
  await allow(ctx, caller, 'system.usage.miniapps');
  return miniappUsage(ctx, from, to);
}

/** `kernel.appData`: another app's data. */
export async function readAppData(ctx: Ctx, caller: Caller, otherId: string): Promise<MiniappData> {
  await allow(ctx, caller, 'kernel.appData');
  return getData(ctx, otherId, true);
}

export async function writeAppData(
  ctx: Ctx,
  caller: Caller,
  otherId: string,
  data: unknown,
  rev: number | null,
) {
  await allow(ctx, caller, 'kernel.appData', true);
  return putData(ctx, otherId, data, rev);
}
