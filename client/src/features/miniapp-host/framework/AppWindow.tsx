import { useParams } from 'react-router-dom';
import { RoleHost } from './RoleHost';

/** /miniapps/:appId: drawn by the kernel app holding `appWindow` (system UI). */
export default function AppWindow() {
  const { appId = '' } = useParams();
  return <RoleHost key={appId} role="appWindow" appId={appId} />;
}
