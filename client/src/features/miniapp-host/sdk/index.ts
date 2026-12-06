/**
 * The miniapp toolkit: everything a miniapp (client/miniapps/<id>/) may use from the site. It
 * runs only inside the app's own sandboxed frame, and reaches the site through the bridge
 * (`frame/`). See client/miniapps/README.md.
 */
export { defineMiniapp } from './types';
export type {
  Glyph,
  MiniappCategory,
  MiniappCode,
  MiniappDefinition,
  MiniappIconImage,
  MiniappIconSpec,
  MiniappLiveIcon,
  MiniappManifest,
  MiniappPermission,
} from './types';
export { AppImage, downloadFile, useBlobUrl } from './media';
export { useAskPermission, useMiniapp, useOpenPlace, usePermission } from './context';
export type { MiniappPlaceLink, MiniappSummary } from './context';
export { useAppData } from './data';
export type { AppData } from './data';
export { addDays, dateOf, dayKey, useNow } from './dates';
export { useStatusBarColor } from './statusBar';
export { useView } from './view';
export {
  useAccountProfile,
  useAppFiles,
  useAppManager,
  useDocuments,
  useInternet,
  useKernel,
  useMiniappList,
  useMiniappUsage,
  usePermissionInfo,
  usePermissionManager,
  useStorageInfo,
  useWallpaper,
} from './gateway';
export type {
  AppDocuments,
  AppFile,
  AppFiles,
  Internet,
  MiniappListItem,
  Reach,
  WallpaperAccess,
  WebRequestInit,
  WebResponse,
} from './gateway';
export { ApiError, errorMessage } from './frame/net';
/** The built-in backgrounds for the miniapps screen (the Wallpaper app). */
export { WALLPAPERS as WALLPAPER_TEMPLATES } from '../wallpapers';
export type {
  DocumentFile,
  MiniappConsent,
  MiniappDocuments,
  MiniappDocumentScope,
  MiniappFileLimits,
  MiniappWallpaper,
  MiniappPermissionInfo,
  MiniappPermissionTier,
  StorageInfo,
} from '../../../../../shared/types';
export {
  Button,
  Card,
  cn,
  formatBytes,
  IconButton,
  SectionLabel,
  useBackToClose,
  useConfirm,
  useToast,
} from './ui';
