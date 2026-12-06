import { useRef, useState } from 'react';
import {
  useBackToClose,
  useMiniapp,
  useMiniappList,
  useStorageInfo,
  useView,
  type MiniappPermission,
} from '@miniapp/sdk';
import { AskPage, PickPage } from './AskPage';
import { AboutPage, AppsPage, PermissionsPage, StoragePage } from './Pages';
import { AppDataPage, AppPage } from './AppPage';
import { HomePage } from './HomePage';
import type { Page } from './nav';

/**
 * The page the site opened Settings for: `app:<id>` (a long press's "Miniapp info"),
 * `ask:<id>:<p1>+<p2>` (an app asking for permissions) or `pick:<id>` (choosing its files).
 */
function startOf(opened: string | null): Page[] {
  const [kind, id = '', perms = ''] = opened?.split(':') ?? [];
  if (kind === 'app') return [{ kind: 'app', id }];
  if (kind === 'pick') return [{ kind: 'pick', id }];
  if (kind === 'ask')
    return [{ kind: 'ask', id, perms: perms.split('+').filter(Boolean) as MiniappPermission[] }];
  return [];
}

/**
 * Settings, the way a phone's are: a list of rows, each opening a page. The pages are a stack:
 * Back (the phone's, or the arrow at the top) returns to the page before. Opened for an app
 * (Miniapp info), its page is the first screen, and the phone's Back leaves Settings from it.
 */
export default function SettingsApp() {
  const { opened } = useMiniapp();
  const [stack, setStack] = useState<Page[]>(() => startOf(opened));
  // Pages below `base` were the first screen, not opened here: no history step of their own.
  const base = useRef(stack.length);
  if (stack.length < base.current) base.current = stack.length;
  const list = useMiniappList();
  const storage = useStorageInfo();
  const top = stack.at(-1) ?? { kind: 'home' as const };
  useView(top.kind === 'home' ? null : top.kind);

  const open = (p: Page) => setStack((s) => [...s, p]);
  const back = () => setStack((s) => s.slice(0, -1));
  const nav = { open, back };
  const first = stack.length === base.current;

  return (
    <>
      {stack.map((_, i) =>
        i < base.current ? null : (
          <BackStep key={i} onBack={() => setStack((s) => s.slice(0, i))} />
        ),
      )}
      {top.kind === 'home' ? (
        <HomePage nav={nav} list={list} storage={storage} />
      ) : top.kind === 'apps' ? (
        <AppsPage nav={nav} list={list} />
      ) : top.kind === 'app' ? (
        <AppPage
          nav={nav}
          id={top.id}
          list={list}
          storage={storage}
          back={first ? 'Settings' : 'Apps'}
        />
      ) : top.kind === 'appData' ? (
        <AppDataPage nav={nav} id={top.id} list={list} storage={storage} />
      ) : top.kind === 'storage' ? (
        <StoragePage nav={nav} list={list} storage={storage} />
      ) : top.kind === 'ask' ? (
        <AskPage nav={nav} id={top.id} perms={top.perms} list={list} />
      ) : top.kind === 'pick' ? (
        <PickPage nav={nav} id={top.id} list={list} />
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
