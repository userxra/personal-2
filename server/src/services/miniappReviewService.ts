import type {
  MiniappCatalogEntry,
  MiniappPermission,
  MiniappReview,
  MiniappReviewDecision,
  MiniappReviewEvent,
} from '../../../shared/types.js';
import * as catalogRepo from '../data/miniappCatalogRepo.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import {
  grantable,
  isKernelPermission,
  isMiniappPermission,
  mayRequest,
  miniappMay,
} from '../permissions.js';
import { notifyChange, type Ctx } from './context.js';

/**
 * Miniapp review, the way an app store works: an app in the build that has no approval for its
 * version and permissions waits in Review (reviewers only), and is neither in the Store nor on
 * anyone's screen until a reviewer publishes it with the permissions they grant. Published apps
 * can be taken out of the Store again, or have their permissions changed, at any time. Install
 * state and data on each account are never touched by a decision: an app taken out and
 * published again comes back exactly as it was.
 */
const KEEP_HISTORY = 50;

/** What everyone sees: whether each reviewed app may run, and with what. */
export async function catalog(): Promise<Record<string, MiniappCatalogEntry>> {
  const all = await catalogRepo.listAll();
  return Object.fromEntries(
    [...all].map(([id, r]): [string, MiniappCatalogEntry] => [
      id,
      {
        status: r.status,
        version: r.version,
        requested: r.requested,
        granted: r.granted,
        reviewedAt: r.reviewedAt,
        decidedVersion: r.decidedVersion,
        ...(r.system && { system: true }),
        ...(r.hosts?.length && { hosts: r.hosts }),
      },
    ]),
  );
}

export async function entryOf(appId: string): Promise<MiniappCatalogEntry | null> {
  return catalogRepo.get(appId);
}

/** Throws 403 unless the app is published and holds `permission`. */
export async function requireGrant(appId: string, permission: MiniappPermission): Promise<void> {
  const entry = await catalogRepo.get(appId);
  if (!miniappMay(entry, permission))
    throw new AppError(
      403,
      'MINIAPP_PERMISSION',
      entry?.status === 'published'
        ? `This miniapp hasn't been granted “${permission}”`
        : 'This miniapp isn’t in the Store (it is waiting for review or was taken out)',
      { permission },
    );
}

/** Throws 403 unless the app is in the Store. */
export async function requirePublished(appId: string): Promise<MiniappCatalogEntry> {
  const entry = await catalogRepo.get(appId);
  if (entry?.status !== 'published')
    throw new AppError(
      403,
      'MINIAPP_NOT_PUBLISHED',
      'This miniapp isn’t in the Store (it is waiting for review or was taken out)',
    );
  return entry;
}

export async function listReviews(): Promise<MiniappReview[]> {
  const all = await catalogRepo.listAll();
  return [...all].map(([appId, r]) => ({ appId, ...r }));
}

export async function decide(
  ctx: Ctx,
  appId: string,
  input: MiniappReviewDecision,
): Promise<MiniappReview> {
  const requested = [...new Set(input.requested)];
  if (!requested.every(isMiniappPermission)) throw badRequest('Unknown permission requested');
  const granted = input.action === 'publish' ? [...new Set(input.granted)] : [];
  if (!grantable(requested, granted))
    throw badRequest('Only permissions the app asks for can be granted');
  // Kernel permissions are system apps' only: a miniapp asking for one can't be published at all.
  if (input.action === 'publish' && !mayRequest(requested, !!input.manifest.system))
    throw badRequest(
      `Only system apps may ask for kernel permissions (${requested.filter(isKernelPermission).join(', ')})`,
    );
  if (input.manifest.version.length > 40) throw badRequest('Version too long');
  const { required = [], askWhenUsed = [] } = input.manifest;
  if (![...required, ...askWhenUsed].every((p) => requested.includes(p)))
    throw badRequest('Required and asked-when-used permissions must be ones it asks for');
  if (required.some((p) => askWhenUsed.includes(p)))
    throw badRequest('A permission is either required or asked when used, not both');
  // The web addresses it may reach are approved with `app.internet`, and only with it.
  const hosts = granted.includes('app.internet') ? [...new Set(input.manifest.hosts ?? [])] : [];
  if (granted.includes('app.internet') && !hosts.length)
    throw badRequest('It asks to use the internet but lists no web addresses');

  const at = new Date().toISOString();
  const record = await catalogRepo.decide(appId, (current) => {
    if (input.action === 'unpublish' && current?.status !== 'published')
      throw notFound('This miniapp isn’t in the Store');
    const sameVersion = current?.version === input.manifest.version;
    const event: MiniappReviewEvent = {
      at,
      by: ctx.userId,
      action:
        input.action === 'publish'
          ? current?.status === 'published' && sameVersion
            ? 'permissions'
            : 'published'
          : input.action === 'reject'
            ? 'rejected'
            : 'unpublished',
      version: input.manifest.version,
      granted: input.action === 'publish' ? granted : (current?.granted ?? []),
      note: input.note,
    };
    const history = [event, ...(current?.history ?? [])].slice(0, KEEP_HISTORY);
    const base = { reviewedAt: at, note: input.note, history };
    if (input.action === 'publish')
      return {
        ...base,
        status: 'published',
        version: input.manifest.version,
        decidedVersion: input.manifest.version,
        requested,
        granted,
        manifest: input.manifest,
        // Taken from the app's own definition, which the reviewer sees and approves.
        system: !!input.manifest.system,
        hosts,
      };
    if (input.action === 'reject') {
      // Turning down an update leaves the approved version in the Store as it was.
      if (current?.status === 'published')
        return { ...current, ...base, decidedVersion: input.manifest.version };
      return {
        ...base,
        status: 'rejected',
        version: current?.version ?? null,
        decidedVersion: input.manifest.version,
        requested,
        granted: [],
        manifest: input.manifest,
      };
    }
    return { ...current!, ...base, status: 'unpublished' };
  });
  // The reviewer's other tabs and devices update; other accounts see it on their next load.
  notifyChange(ctx, 'miniapp', appId);
  return { appId, ...record };
}
