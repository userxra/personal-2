import { lazy } from 'react';
import { defineKernelApp } from '@miniapp/kernel';

export default defineKernelApp({
  id: 'permission-controller',
  name: 'Permission controller',
  description:
    'Shows the owner each permission request from a miniapp, one at a time, by opening Settings on top.',
  version: '1.0.0',
  roles: {
    permissionController: lazy(() => import('./PermissionController')),
  },
});
