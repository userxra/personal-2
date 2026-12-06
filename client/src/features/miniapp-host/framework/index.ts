/**
 * `@miniapp/kernel`: the framework toolkit for kernel apps (client/kernel/<id>/), the way a
 * phone's privileged apps are built on its framework's hidden APIs. Only kernel apps may import
 * it (lint); miniapps get `@miniapp/sdk` and nothing else. Everything here is the site's own
 * code, exposed as is: what the miniapps area knows (state, layout, badges, wallpaper), how it
 * runs a miniapp (`MiniappHost`, in its sandboxed frame), the permission requests' queue, and
 * the site's UI pieces the screens are drawn with.
 *
 * To give kernel apps something new, export it here (and say so in docs/miniapps/KERNEL.md).
 */

// Declaring a kernel app.
export { defineKernelApp, KERNEL_APP_IDS } from './types';
export type { KernelAppDefinition, KernelRole, KernelRoles } from './types';

// The miniapps area's state and rules.
export * from '../access';
export * from '../api';
export * from '../badges';
export * from '../builtins';
export * from '../launch';
export * from '../layout';
export { miniappById, MINIAPPS } from '../registry';
export type { AppManifest } from '../registry';

// Running miniapps, each in its own sandboxed frame, and the window around one.
export { FrameHost as MiniappHost } from '../frame/FrameHost';
export type { FrameHostProps as MiniappHostProps } from '../frame/FrameHost';
export { pathOf } from '../frame/routes';
export { MiniappFrame } from '../Frame';

// The permission controller: requests waiting for the owner, and Settings shown for them.
export { usePermissionQueue } from './requests';
export type { PermissionRequest } from './requests';
export { SettingsLayer, settingsReady } from '../SettingsLayer';

// Icons and wallpaper.
export * from '../iconLooks';
export * from '../MiniappIcon';
export * from '../pictureTone';
export * from '../wallpapers';

// The site's own UI and plumbing.
export { Link, useNavigate, useParams } from 'react-router-dom';
export { Page, PAGE_FRAME } from '../../../components/shell/PageHeader';
export { Dialog } from '../../../components/ui/Dialog';
export { PointMenu } from '../../../components/ui/Menu';
export type { MenuItem } from '../../../components/ui/Menu';
export { Loading } from '../../../components/ui/misc';
export { useToast } from '../../../context/ToastContext';
export { errorMessage } from '../../../lib/apiFetch';
export { openedFrom, useBackToClose } from '../../../lib/backClose';
export { holdWork, useHoldWork } from '../../../lib/busy';
export { cn } from '../../../lib/cn';
export { useNow } from '../sdk/dates';
