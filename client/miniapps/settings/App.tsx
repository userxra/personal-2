import { useState } from 'react';
import { useBackToClose, useMiniappList, useStorageInfo, useView } from '@miniapp/sdk';
import { AboutPage, AppsPage, PermissionsPage, StoragePage } from './Pages';
import { AppPage } from './AppPage';
import { HomePage } from './HomePage';
import type { Page } from './nav';

/**
 * Settings, the way a phone's are: a list of rows, each opening a page. The pages are a stack:
 * Back (the phone's, or the arrow at the top) returns to the page before.
 */
export default function SettingsApp() {
  const [stack, setStack] = useState<Page[]>([]);
  const list = useMiniappList();
  const storage = useStorageInfo();
  const top = stack.at(-1) ?? { kind: 'home' as const };
  useView(top.kind === 'home' ? null : top.kind);

  const open = (p: Page) => setStack((s) => [...s, p]);
  const back = () => setStack((s) => s.slice(0, -1));
  const nav = { open, back };

  return (
    <>
      {stack.map((_, i) => (
        <BackStep key={i} onBack={() => setStack((s) => s.slice(0, i))} />
      ))}
      {top.kind === 'home' ? (
        <HomePage nav={nav} list={list} storage={storage} />
      ) : top.kind === 'apps' ? (
        <AppsPage nav={nav} list={list} />
      ) : top.kind === 'app' ? (
        <AppPage nav={nav} id={top.id} list={list} storage={storage} />
      ) : top.kind === 'storage' ? (
        <StoragePage nav={nav} list={list} storage={storage} />
      ) : top.kind === 'permissions' ? (
        <PermissionsPage nav={nav} list={list} />
      ) : (
        <AboutPage nav={nav} list={list} />
      )}
    </>
  );
}

/** One page on the stack: Back closes it. */
function BackStep({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack);
  return null;
}
