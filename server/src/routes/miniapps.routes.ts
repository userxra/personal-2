import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler.js';
import { badRequest } from '../lib/errors.js';
import { authenticate } from '../middleware/auth.js';
import { createLimiter } from '../middleware/rateLimit.js';
import { imageUpload } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import type { Request } from 'express';
import {
  can,
  MINIAPP_PERMISSIONS,
  MINIAPP_TIERS,
  isMiniappPermission,
  requirePermission,
} from '../permissions.js';
import { MAX_RANGE_DAYS } from '../services/activityService.js';
import { ctxOf } from '../services/context.js';
import * as gateway from '../services/miniappGatewayService.js';
import * as review from '../services/miniappReviewService.js';
import * as service from '../services/miniappService.js';
import { localDate } from './schemas.js';

/** Miniapps: install state, per-app data and the screen's wallpaper (see client/miniapps/). */
const appId = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/, 'Not a miniapp id');
const appParams = z.object({ appId });
const uploadLimiter = createLimiter({
  name: 'miniapp-wallpaper',
  windowMs: 60 * 60 * 1000,
  max: 30,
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

miniappRoutes.put(
  '/wallpaper',
  validate({ body: z.object({ template: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/) }).strict() }),
  asyncHandler(async (req, res) => {
    res.json({ settings: await service.setTemplateWallpaper(ctxOf(req), req.body.template) });
  }),
);

miniappRoutes.post(
  '/wallpaper',
  uploadLimiter,
  imageUpload,
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Choose a picture');
    res.json({ settings: await service.uploadWallpaper(ctxOf(req), req.file.buffer) });
  }),
);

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
    res.json({ review: await review.decide(ctxOf(req), req.params.appId!, req.body) });
  }),
);

// ---------------------------------------------------------------- gateway
// What an app reaches beyond its own data, each behind a permission (miniappGatewayService).
// `preview=1`: a reviewer trying the app in Review (reads only).

const previewQuery = z.object({ preview: z.enum(['1']).optional() });
const callerOf = (req: Request) => {
  const preview = req.query.preview === '1';
  if (preview && !canReview(req)) throw badRequest('Only a reviewer can try apps in review');
  return { appId: req.params.appId!, preview };
};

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
    res.json(await gateway.apps(ctxOf(req), callerOf(req)));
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
