import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler.js';
import { badRequest } from '../lib/errors.js';
import { authenticate } from '../middleware/auth.js';
import { createLimiter } from '../middleware/rateLimit.js';
import { miniappFileUpload } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import type { Request } from 'express';
import {
  can,
  MINIAPP_PERMISSIONS,
  MINIAPP_TIERS,
  isKernelApp,
  isInternetHost,
  isMiniappPermission,
  isReservedAppId,
  MAX_INTERNET_HOSTS,
  requirePermission,
} from '../permissions.js';
import { MAX_RANGE_DAYS } from '../services/activityService.js';
import { ctxOf } from '../services/context.js';
import * as gateway from '../services/miniappGatewayService.js';
import * as review from '../services/miniappReviewService.js';
import * as service from '../services/miniappService.js';
import { localDate } from './schemas.js';
import { parseRange, sendStoredFile } from './sendFile.js';

/** Miniapps: install state, per-app data and the screen's wallpaper (see client/miniapps/). */
const appId = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/, 'Not a miniapp id');
const appParams = z.object({ appId });
const fileId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
/** Wallpaper pictures and miniapp files. */
const uploadLimiter = createLimiter({
  name: 'miniapp-files',
  windowMs: 60 * 60 * 1000,
  max: 60,
});

export const miniappRoutes = Router();
miniappRoutes.use(authenticate, requirePermission('content:manage-own'));

const canReview = (req: Request) => can(req.user!, 'miniapps:review');
const stateOf = (req: Request) => service.getState(ctxOf(req), canReview(req));

miniappRoutes.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ state: await stateOf(req) });
  }),
);

miniappRoutes.put(
  '/apps/:appId',
  validate({
    params: appParams,
    body: z.object({ enabled: z.boolean().optional(), onHome: z.boolean().optional() }).strict(),
  }),
  asyncHandler(async (req, res) => {
    await service.setInstall(ctxOf(req), req.params.appId!, req.body);
    res.json({ state: await stateOf(req) });
  }),
);

/** The owner's answers about an app's permissions (given in Settings, `kernel.permissions`). */
const consentBody = z
  .object({
    consent: z
      .record(z.string().refine(isMiniappPermission, 'Unknown permission'), z.boolean())
      .refine((c) => Object.keys(c).length > 0 && Object.keys(c).length <= 20, 'One to 20'),
  })
  .strict();

miniappRoutes.put(
  '/order',
  validate({ body: z.object({ order: z.array(appId).max(200) }).strict() }),
  asyncHandler(async (req, res) => {
    await service.setOrder(ctxOf(req), req.body.order);
    res.status(204).end();
  }),
);

const tile = z.string().regex(/^(widget:|folder:)?[a-z][a-z0-9-]{1,39}$/, 'Not a tile');
const folders = z
  .record(
    z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
    z.object({ name: z.string().trim().max(40), apps: z.array(appId).max(60) }).strict(),
  )
  .refine((f) => Object.keys(f).length <= 60, 'Too many folders');
miniappRoutes.put(
  '/layout',
  validate({
    body: z.object({ layout: z.array(tile).max(300), folders: folders.optional() }).strict(),
  }),
  asyncHandler(async (req, res) => {
    await service.setLayout(ctxOf(req), req.body.layout, req.body.folders);
    res.json({ state: await stateOf(req) });
  }),
);

miniappRoutes.get(
  '/apps/:appId/data',
  validate({ params: appParams }),
  asyncHandler(async (req, res) => {
    res.json(await service.getData(ctxOf(req), req.params.appId!, canReview(req)));
  }),
);

miniappRoutes.put(
  '/apps/:appId/data',
  validate({
    params: appParams,
    body: z
      .object({ data: z.unknown(), rev: z.number().int().min(0).nullable().optional() })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      await service.putData(ctxOf(req), req.params.appId!, req.body.data, req.body.rev ?? null),
    );
  }),
);

miniappRoutes.delete(
  '/apps/:appId/data',
  validate({ params: appParams }),
  asyncHandler(async (req, res) => {
    await service.deleteData(ctxOf(req), req.params.appId!);
    res.status(204).end();
  }),
);

// The screen draws its wallpaper with these; choosing and keeping pictures is the Wallpaper
// app's, through the gateway (`system.wallpaper`).
for (const which of ['file', 'thumb'] as const) {
  miniappRoutes.get(
    `/wallpapers/:id/${which}`,
    validate({ params: z.object({ id: fileId }) }),
    asyncHandler(async (req, res) => {
      const f = await service.openWallpaperFile(ctxOf(req), req.params.id!, which);
      await sendStoredFile(res, f, false);
    }),
  );
}

/** The picture never changes for a version (a new upload gets a new one): cache it for good. */
miniappRoutes.get(
  '/wallpaper/:version',
  validate({ params: z.object({ version: z.string().regex(/^[0-9a-f]{16}$/) }) }),
  asyncHandler(async (req, res) => {
    const f = await service.openWallpaper(ctxOf(req), req.params.version!);
    res.set({
      'Content-Type': f.contentType,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(f.stream, res);
  }),
);

// ---------------------------------------------------------------- permissions and review

/** Every permission a miniapp can ask for, by tier (labels for the Store and Review). */
miniappRoutes.get(
  '/permissions',
  asyncHandler(async (_req, res) => {
    res.json({ tiers: MINIAPP_TIERS, permissions: MINIAPP_PERMISSIONS });
  }),
);

const permissionList = z
  .array(z.string().refine(isMiniappPermission, 'Unknown permission'))
  .max(50);
const decisionBody = z
  .object({
    action: z.enum(['publish', 'reject', 'unpublish']),
    manifest: z
      .object({
        name: z.string().trim().min(1).max(60),
        version: z.string().regex(/^\d+\.\d+\.\d+$/, 'A version like 1.0.0'),
        description: z.string().max(500),
        category: z.string().max(40),
        author: z.string().max(80),
        reasons: z.record(z.string().refine(isMiniappPermission), z.string().max(300)),
        fingerprint: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .nullable(),
        system: z.boolean().optional(),
        required: permissionList.optional(),
        askWhenUsed: permissionList.optional(),
        hosts: z
          .array(z.string().refine(isInternetHost, 'Not a public host name'))
          .max(MAX_INTERNET_HOSTS)
          .optional(),
      })
      .strict(),
    requested: permissionList,
    granted: permissionList.default([]),
    note: z.string().trim().max(2000).default(''),
  })
  .strict();

/** Reviewers only: every decision, with history. */
miniappRoutes.get(
  '/review',
  requirePermission('miniapps:review'),
  asyncHandler(async (_req, res) => {
    res.json({ items: await review.listReviews() });
  }),
);

miniappRoutes.post(
  '/review/:appId',
  requirePermission('miniapps:review'),
  validate({ params: appParams, body: decisionBody }),
  asyncHandler(async (req, res) => {
    // Review and the kernel apps are the site's own: never reviewed.
    if (isReservedAppId(req.params.appId!)) throw badRequest('Not a miniapp id');
    res.json({ review: await review.decide(ctxOf(req), req.params.appId!, req.body) });
  }),
);

// ---------------------------------------------------------------- gateway
// What an app reaches beyond its own data, each behind a permission (miniappGatewayService).
// `preview=1`: a reviewer trying the app in Review (reads only).

const previewQuery = z.object({ preview: z.enum(['1']).optional() });
const callerOf = (req: Request) => {
  // A kernel app calls with its own id (it holds every permission); Review is not an app.
  if (isReservedAppId(req.params.appId!) && !isKernelApp(req.params.appId!))
    throw badRequest('Not a miniapp id');
  const preview = req.query.preview === '1';
  if (preview && isKernelApp(req.params.appId!)) throw badRequest('Kernel apps aren’t reviewed');
  if (preview && !canReview(req)) throw badRequest('Only a reviewer can try apps in review');
  return { appId: req.params.appId!, preview };
};

/** `app.internet`: per account, generous for an app and tight for anything running away. */
const internetLimiter = createLimiter({
  name: 'miniapp-internet',
  windowMs: 60 * 1000,
  max: 60,
});
const headerName = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Not a header name');

miniappRoutes.post(
  '/apps/:appId/gateway/internet',
  internetLimiter,
  validate({
    params: appParams,
    query: previewQuery,
    body: z
      .object({
        url: z.string().max(2048),
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
        headers: z
          .record(
            headerName,
            z
              .string()
              .max(2000)
              .regex(/^[\x20-\x7e\t]*$/, 'Printable text'),
          )
          .refine((h) => Object.keys(h).length <= 20, 'At most 20 headers')
          .default({}),
        body: z.string().max(100_000).optional(),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.internet(ctxOf(req), callerOf(req), req.body));
  }),
);

miniappRoutes.get(
  '/apps/:appId/gateway/profile',
  validate({ params: appParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.profile(ctxOf(req), callerOf(req)));
  }),
);

miniappRoutes.get(
  '/apps/:appId/gateway/apps',
  validate({ params: appParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.apps(ctxOf(req), callerOf(req), canReview(req)));
  }),
);

const usageQuery = previewQuery
  .extend({ from: localDate, to: localDate })
  .refine((q) => q.from <= q.to, 'from must not be after to')
  .refine(
    (q) => Date.parse(q.to) - Date.parse(q.from) <= (MAX_RANGE_DAYS - 1) * 24 * 60 * 60 * 1000,
    `At most ${MAX_RANGE_DAYS} days at a time`,
  );
miniappRoutes.get(
  '/apps/:appId/gateway/usage/miniapps',
  validate({ params: appParams, query: usageQuery }),
  asyncHandler(async (req, res) => {
    const { from, to } = req.query as unknown as { from: string; to: string };
    res.json({ usage: await gateway.usage(ctxOf(req), callerOf(req), from, to) });
  }),
);

const otherParams = z.object({ appId, otherId: appId });
miniappRoutes.get(
  '/apps/:appId/gateway/data/:otherId',
  validate({ params: otherParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.readAppData(ctxOf(req), callerOf(req), req.params.otherId!));
  }),
);

miniappRoutes.put(
  '/apps/:appId/gateway/data/:otherId',
  validate({
    params: otherParams,
    query: previewQuery,
    body: z
      .object({ data: z.unknown(), rev: z.number().int().min(0).nullable().optional() })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      await gateway.writeAppData(
        ctxOf(req),
        callerOf(req),
        req.params.otherId!,
        req.body.data,
        req.body.rev ?? null,
      ),
    );
  }),
);

// app.files: the app's own files in Documents / AppData / <app id>.
const fileParams = z.object({ appId, fileId });
const fileQuery = previewQuery.extend({ download: z.enum(['1']).optional() });

miniappRoutes.get(
  '/apps/:appId/gateway/files',
  validate({ params: appParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.listFiles(ctxOf(req), callerOf(req)));
  }),
);

miniappRoutes.post(
  '/apps/:appId/gateway/files',
  uploadLimiter,
  validate({ params: appParams, query: previewQuery }),
  // The caller is checked before the upload is read, so a refused app never uploads bytes.
  asyncHandler(async (req, _res, next) => {
    await gateway.checkFiles(ctxOf(req), callerOf(req), true);
    next();
  }),
  miniappFileUpload,
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Choose a file');
    res.status(201).json({ file: await gateway.uploadFile(ctxOf(req), callerOf(req), req.file) });
  }),
);

for (const which of ['file', 'thumb'] as const) {
  miniappRoutes.get(
    `/apps/:appId/gateway/files/:fileId/${which}`,
    validate({ params: fileParams, query: fileQuery }),
    asyncHandler(async (req, res) => {
      const f = await gateway.openFile(
        ctxOf(req),
        callerOf(req),
        req.params.fileId!,
        which,
        parseRange(req.get('range')),
      );
      await sendStoredFile(res, f, req.query.download === '1');
    }),
  );
}

miniappRoutes.delete(
  '/apps/:appId/gateway/files/:fileId',
  validate({ params: fileParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    await gateway.deleteFile(ctxOf(req), callerOf(req), req.params.fileId!);
    res.status(204).end();
  }),
);

// system.storage
miniappRoutes.get(
  '/apps/:appId/gateway/storage',
  validate({ params: appParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.storageInfo(ctxOf(req), callerOf(req)));
  }),
);

// documents.read: the owner's own Documents, read only.
miniappRoutes.get(
  '/apps/:appId/gateway/documents',
  validate({ params: appParams, query: previewQuery.extend({ folder: fileId.optional() }) }),
  asyncHandler(async (req, res) => {
    const folder = (req.query.folder as string | undefined) ?? null;
    res.json(await gateway.listDocuments(ctxOf(req), callerOf(req), folder));
  }),
);

for (const which of ['file', 'thumb'] as const) {
  miniappRoutes.get(
    `/apps/:appId/gateway/documents/:fileId/${which}`,
    validate({ params: fileParams, query: fileQuery }),
    asyncHandler(async (req, res) => {
      const f = await gateway.openDocumentFile(
        ctxOf(req),
        callerOf(req),
        req.params.fileId!,
        which,
        parseRange(req.get('range')),
      );
      await sendStoredFile(res, f, req.query.download === '1');
    }),
  );
}

// kernel.apps
miniappRoutes.put(
  '/apps/:appId/gateway/apps/:otherId',
  validate({
    params: otherParams,
    query: previewQuery,
    body: z
      .object({ enabled: z.boolean().optional(), onHome: z.boolean().optional() })
      .strict()
      .refine((b) => b.enabled !== undefined || b.onHome !== undefined, 'Nothing to change'),
  }),
  asyncHandler(async (req, res) => {
    await gateway.installApp(ctxOf(req), callerOf(req), req.params.otherId!, req.body);
    res.json({ state: await stateOf(req) });
  }),
);

miniappRoutes.put(
  '/apps/:appId/gateway/apps/:otherId/permissions',
  validate({ params: otherParams, query: previewQuery, body: consentBody }),
  asyncHandler(async (req, res) => {
    await gateway.setAppConsent(ctxOf(req), callerOf(req), req.params.otherId!, req.body.consent);
    res.json({ state: await stateOf(req) });
  }),
);

miniappRoutes.delete(
  '/apps/:appId/gateway/apps/:otherId/data',
  validate({ params: otherParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    await gateway.clearApp(ctxOf(req), callerOf(req), req.params.otherId!);
    res.json({ state: await stateOf(req) });
  }),
);

// kernel.permissions: answers about another app's permissions, and what it may read.
miniappRoutes.put(
  '/apps/:appId/gateway/apps/:otherId/documents',
  validate({
    params: otherParams,
    query: previewQuery,
    body: z
      .object({
        folders: z.array(fileId).max(gateway.MAX_PICKED),
        files: z.array(fileId).max(gateway.MAX_PICKED),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    await gateway.setAppDocuments(ctxOf(req), callerOf(req), req.params.otherId!, req.body);
    res.json({ state: await stateOf(req) });
  }),
);

// system.wallpaper: the screen's wallpaper and the owner's pictures for it.
const wallpaperBody = z.union([
  z.object({ template: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/) }).strict(),
  z.object({ file: fileId }).strict(),
  z.object({ image: z.string().regex(/^[0-9a-f]{16}$/) }).strict(),
]);

miniappRoutes.get(
  '/apps/:appId/gateway/wallpaper',
  validate({ params: appParams, query: previewQuery }),
  asyncHandler(async (req, res) => {
    res.json(await gateway.wallpapers(ctxOf(req), callerOf(req)));
  }),
);

miniappRoutes.put(
  '/apps/:appId/gateway/wallpaper',
  validate({ params: appParams, query: previewQuery, body: wallpaperBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof wallpaperBody>;
    const wallpaper =
      'template' in b
        ? { kind: 'template' as const, id: b.template }
        : 'file' in b
          ? { kind: 'file' as const, id: b.file }
          : { kind: 'image' as const, version: b.image };
    res.json({ settings: await gateway.setScreenWallpaper(ctxOf(req), callerOf(req), wallpaper) });
  }),
);

miniappRoutes.post(
  '/apps/:appId/gateway/wallpaper/pictures',
  uploadLimiter,
  validate({ params: appParams, query: previewQuery }),
  asyncHandler(async (req, _res, next) => {
    await gateway.checkWallpaper(ctxOf(req), callerOf(req));
    next();
  }),
  miniappFileUpload,
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Choose a picture');
    res.status(201).json({ file: await gateway.addWallpaper(ctxOf(req), callerOf(req), req.file) });
  }),
);

miniappRoutes.delete(
  '/apps/:appId/gateway/wallpaper/pictures/:id',
  validate({
    params: z.object({ appId, id: z.union([fileId, z.literal('legacy')]) }),
    query: previewQuery,
  }),
  asyncHandler(async (req, res) => {
    res.json({
      settings: await gateway.removeWallpaper(ctxOf(req), callerOf(req), req.params.id!),
    });
  }),
);

for (const which of ['file', 'thumb'] as const) {
  miniappRoutes.get(
    `/apps/:appId/gateway/wallpaper/pictures/:id/${which}`,
    validate({ params: z.object({ appId, id: fileId }), query: previewQuery }),
    asyncHandler(async (req, res) => {
      const f = await gateway.openWallpaperPicture(
        ctxOf(req),
        callerOf(req),
        req.params.id!,
        which,
      );
      await sendStoredFile(res, f, false);
    }),
  );
}

miniappRoutes.get(
  '/apps/:appId/gateway/wallpaper/legacy/:version',
  validate({
    params: z.object({ appId, version: z.string().regex(/^[0-9a-f]{16}$/) }),
    query: previewQuery,
  }),
  asyncHandler(async (req, res) => {
    const f = await gateway.openLegacyWallpaper(ctxOf(req), callerOf(req), req.params.version!);
    res.set({
      'Content-Type': f.contentType,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(f.stream, res);
  }),
);
