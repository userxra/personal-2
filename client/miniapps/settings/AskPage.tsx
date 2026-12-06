import { AlertTriangle, Check, ChevronRight, FileText, Folder } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Button,
  cn,
  useBackToClose,
  useDocuments,
  useMiniapp,
  usePermissionInfo,
  usePermissionManager,
  useToast,
  type MiniappDocuments,
  type MiniappDocumentScope,
  type MiniappListItem,
  type MiniappPermission,
  type MiniappPermissionInfo,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import type { AppList, Nav } from './nav';

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'Something went wrong';

/** How each tier looks on a request: calm for sensitive, amber for system, red for kernel. */
const TONE: Record<string, string> = {
  normal: 'text-ink-faint',
  sensitive: 'text-accent',
  system: 'text-warn',
  kernel: 'text-bad',
};

/** The owner's yes or no to a permission. */
export function Switch({
  on,
  label,
  disabled,
  onChange,
}: {
  on: boolean;
  label: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50',
        on ? 'border-accent-strong bg-accent-strong' : 'border-line-strong bg-surface-2',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute h-[1.125rem] w-[1.125rem] rounded-full transition-transform',
          on ? 'translate-x-[1.125rem] bg-accent-ink' : 'translate-x-[0.1875rem] bg-ink-faint',
        )}
      />
    </button>
  );
}

/**
 * Special access (`special` permissions, such as reading all files): a warning that says what
 * it can do, and Allow only after a 10-second wait, so it is never turned on by a quick tap.
 */
export function SpecialDialog({
  app,
  info,
  onAllow,
  onCancel,
}: {
  app: MiniappListItem;
  info: MiniappPermissionInfo;
  onAllow: () => void;
  onCancel: () => void;
}) {
  const [left, setLeft] = useState(10);
  useBackToClose(true, onCancel);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="special-title"
        className="w-full max-w-[26rem] overflow-hidden rounded-lg border border-bad/50 bg-raised shadow-[0_12px_32px_-8px_rgb(0_0_0/0.6)]"
      >
        <div className="flex flex-col items-center gap-3 px-5 pt-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-bad/15 text-bad">
            <AlertTriangle className="h-6 w-6" aria-hidden />
          </span>
          <h2 id="special-title" className="font-serif text-xl leading-snug text-ink">
            Let {app.name} {info.label.charAt(0).toLowerCase() + info.label.slice(1)}?
          </h2>
        </div>
        <div className="space-y-3 px-5 pb-5 pt-3 text-sm text-ink-muted">
          <p>{info.description}</p>
          <ul className="list-disc space-y-1 pl-5 text-xs marker:text-ink-faint">
            <li>It can open every file and folder of yours in Documents, now and later.</li>
            <li>
              It can’t change or delete them, nor see entries’ files, apps’ files or the vault.
            </li>
            <li>Allow it only if you trust this app completely. You can turn it off any time.</li>
          </ul>
          {app.about?.permissions[info.id] && (
            <p className="text-xs">
              <span className="text-ink-faint">Why it asks: </span>
              {app.about.permissions[info.id]}
            </p>
          )}
        </div>
        <div className="flex gap-2 border-t border-line p-3">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 flex-1 rounded border border-line-strong bg-surface-2 text-sm font-medium text-ink hover:bg-surface-2/70"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onAllow}
            disabled={left > 0}
            className="h-10 flex-1 rounded bg-bad text-sm font-medium text-white tabular-nums hover:bg-bad/85 disabled:opacity-50"
          >
            {left > 0 ? `Allow (${left})` : 'Allow'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * A request from an app (`ask:<id>:<p1>+<p2>`), as a phone's Settings opened on one switch:
 * the app, what it asks for, a switch for each (off unless already allowed). Reading files you
 * pick opens the picker; special access warns first. Done saves the answers (anything left off
 * is a no) and returns to the app; Back returns without answering, so it may ask again.
 */
export function AskPage({
  nav,
  id,
  perms,
  list,
}: {
  nav: Nav;
  id: string;
  perms: MiniappPermission[];
  list: AppList;
}) {
  const { close } = useMiniapp();
  const info = usePermissionInfo();
  const manager = usePermissionManager();
  const toast = useToast();
  const app = list.data?.find((a) => a.id === id);
  const [on, setOn] = useState<Partial<Record<MiniappPermission, boolean>>>({});
  const [special, setSpecial] = useState<MiniappPermissionInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const leave = () => (close ? close() : nav.back());

  if (!app || !info)
    return (
      <div className="pb-6">
        <p className="text-sm text-ink-muted">
          {list.denied || manager.denied
            ? 'Settings can’t answer for other apps: it wasn’t granted what that needs.'
            : list.data && info
              ? 'This app is gone.'
              : ''}
        </p>
        {(list.denied || manager.denied || (list.data && info)) && (
          <Button className="mt-4" onClick={leave}>
            Back
          </Button>
        )}
      </div>
    );

  const infoOf = (p: MiniappPermission): MiniappPermissionInfo =>
    info.permissions.find((x) => x.id === p) ?? {
      id: p,
      tier: 'kernel',
      label: p,
      description: '',
    };
  const asked = perms.filter((p) => app.granted.includes(p));
  const isOn = (p: MiniappPermission) => on[p] ?? app.consent[p] === 'granted';
  const picked = app.documentScope.folders.length + app.documentScope.files.length;
  const required = app.about?.required ?? [];
  const top = asked.reduce<string>((t, p) => {
    const rank = { normal: 0, sensitive: 1, system: 2, kernel: 3 } as Record<string, number>;
    const tier = infoOf(p).tier;
    return (rank[tier] ?? 3) > (rank[t] ?? 0) ? tier : t;
  }, 'sensitive');

  const done = async () => {
    setBusy(true);
    try {
      // Picking files answers documents.read by itself; the rest: as the switches are.
      const answers = Object.fromEntries(
        asked.filter((p) => p !== 'documents.read' || !isOn(p)).map((p) => [p, isOn(p)]),
      );
      if (Object.keys(answers).length) await manager.setPermissions(app.id, answers);
      leave();
    } catch (err) {
      toast({ message: errorText(err), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <AppIcon icon={app.icon} size={64} />
        <h2 className="font-serif text-2xl leading-snug text-ink">
          {required.some((p) => asked.includes(p) && !isOn(p))
            ? `${app.name} needs your permission`
            : `${app.name} asks for permission`}
        </h2>
        <p className="max-w-[28rem] text-sm text-ink-muted">
          Turn on what you want to allow. Anything left off is not allowed; you can change it any
          time in Settings › Apps › {app.name}.
        </p>
        {top === 'kernel' && (
          <p className="flex max-w-[28rem] gap-2 rounded-md border border-bad/50 bg-bad/10 px-3 py-2 text-left text-xs text-ink">
            <AlertTriangle className="mt-px h-4 w-4 shrink-0 text-bad" aria-hidden />
            Kernel access reaches beyond the app itself. Allow it only if you trust this app
            completely.
          </p>
        )}
      </div>

      <ul className="mt-6 divide-y divide-line/70 overflow-hidden rounded-md border border-line bg-surface">
        {asked.map((p) => {
          const pi = infoOf(p);
          const needed = required.includes(p);
          return (
            <li key={p} className="flex items-center gap-3 px-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-ink">{pi.label}</span>
                <span className="block text-xs text-ink-muted">{pi.description}</span>
                {app.about?.permissions[p] && (
                  <span className="mt-1 block text-xs text-ink-muted">
                    <span className="text-ink-faint">Why: </span>
                    {app.about.permissions[p]}
                  </span>
                )}
                <span className={cn('mt-1 block text-2xs uppercase tracking-wide', TONE[pi.tier])}>
                  {info.tiers[pi.tier].label}
                  {needed && ' · Needed to work'}
                  {pi.special && ' · Special access'}
                </span>
              </span>
              {p === 'documents.read' ? (
                <button
                  type="button"
                  onClick={() => nav.open({ kind: 'pick', id: app.id })}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-surface-2"
                >
                  {isOn(p) ? `${picked} picked` : 'Choose'}
                  <ChevronRight className="h-4 w-4 text-ink-faint" aria-hidden />
                </button>
              ) : (
                <Switch
                  on={isOn(p)}
                  label={`Allow ${pi.label}`}
                  disabled={busy}
                  onChange={(v) =>
                    v && pi.special ? setSpecial(pi) : setOn((o) => ({ ...o, [p]: v }))
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {!asked.length && (
        <p className="mt-4 text-sm text-ink-muted">Nothing to answer: review didn’t grant it.</p>
      )}

      <div className="mt-6 flex gap-2">
        <Button className="flex-1" onClick={leave} disabled={busy}>
          Not now
        </Button>
        <Button variant="primary" className="flex-1" busy={busy} onClick={() => void done()}>
          Done
        </Button>
      </div>

      {special && (
        <SpecialDialog
          app={app}
          info={special}
          onCancel={() => setSpecial(null)}
          onAllow={() => {
            setOn((o) => ({ ...o, [special.id]: true }));
            setSpecial(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * Choosing what an app may read (`pick:<id>`, or from its page): the owner's own Documents,
 * browsed folder by folder, with a box on each folder (everything inside, now and later) and
 * file. Managed folders (entries, miniapps) and the vault never appear. Saving allows
 * `documents.read` for what was picked; picking nothing takes it all back.
 */
export function PickPage({ nav, id, list }: { nav: Nav; id: string; list: AppList }) {
  const { close, opened } = useMiniapp();
  const docs = useDocuments();
  const manager = usePermissionManager();
  const toast = useToast();
  const app = list.data?.find((a) => a.id === id);
  const [path, setPath] = useState<{ id: string; name: string }[]>([]);
  const [listing, setListing] = useState<MiniappDocuments | null>(null);
  const [failed, setFailed] = useState(false);
  const [scope, setScope] = useState<MiniappDocumentScope | null>(null);
  const [busy, setBusy] = useState(false);
  const folderId = path.at(-1)?.id ?? null;
  // Opened only to pick (`pick:<id>`): saving returns to the app.
  const alone = opened === `pick:${id}` && !!close;

  const { list: listDocuments } = docs;
  useEffect(() => {
    let live = true;
    setListing(null);
    listDocuments(folderId).then(
      (l) => live && setListing(l),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [listDocuments, folderId]);

  if (!app) return <p className="text-sm text-ink-muted">{list.data ? 'This app is gone.' : ''}</p>;
  const chosen = scope ?? app.documentScope;
  const folders = new Set(chosen.folders);
  const files = new Set(chosen.files);
  // Inside a picked folder, everything is included already.
  const inherited = path.some((f) => folders.has(f.id));
  const toggle = (kind: 'folders' | 'files', itemId: string) =>
    setScope(() => {
      const set = new Set(chosen[kind]);
      if (set.has(itemId)) set.delete(itemId);
      else set.add(itemId);
      return { ...chosen, [kind]: [...set] };
    });
  const count = chosen.folders.length + chosen.files.length;
  const leave = () => (alone ? close!() : nav.back());

  const save = async () => {
    setBusy(true);
    try {
      if (count) await manager.setDocumentScope(app.id, chosen);
      else if (app.consent['documents.read'] === 'granted')
        await manager.setPermission(app.id, 'documents.read', false);
      toast({ message: count ? 'Saved' : 'Nothing picked: it reads nothing' });
      leave();
    } catch (err) {
      toast({ message: errorText(err), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-24">
      {path.length > 0 && <BackStep onBack={() => setPath((p) => p.slice(0, -1))} />}
      <div className="mb-5 flex items-center gap-3">
        <AppIcon icon={app.icon} size={40} />
        <div className="min-w-0">
          <h2 className="font-serif text-xl leading-snug text-ink">Files {app.name} may read</h2>
          <p className="text-xs text-ink-muted">
            Only what you tick, read only. A folder includes everything inside it.
          </p>
        </div>
      </div>

      <nav aria-label="Folder" className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        <button
          type="button"
          onClick={() => setPath([])}
          className={cn('rounded px-1.5 py-0.5', path.length ? 'text-accent' : 'text-ink')}
        >
          Documents
        </button>
        {path.map((f, i) => (
          <span key={f.id} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 text-ink-faint" aria-hidden />
            <button
              type="button"
              onClick={() => setPath((p) => p.slice(0, i + 1))}
              className={cn(
                'max-w-[10rem] truncate rounded px-1.5 py-0.5',
                i < path.length - 1 ? 'text-accent' : 'text-ink',
              )}
            >
              {f.name}
            </button>
          </span>
        ))}
      </nav>

      {!docs.allowed ? (
        <p className="text-sm text-ink-muted">
          Settings can’t browse Documents: it wasn’t granted.
        </p>
      ) : failed ? (
        <p className="text-sm text-bad">Couldn’t open Documents. Try again in a moment.</p>
      ) : !listing ? (
        <div className="h-40" />
      ) : (
        <ul className="divide-y divide-line/70 overflow-hidden rounded-md border border-line bg-surface">
          {listing.folders.map((f) => (
            <li key={f.id} className="flex items-center">
              <Tick
                on={inherited || folders.has(f.id)}
                disabled={inherited || busy}
                label={`Pick ${f.name}`}
                onClick={() => toggle('folders', f.id)}
              />
              <button
                type="button"
                onClick={() => setPath((p) => [...p, f])}
                className="flex min-h-[3rem] min-w-0 flex-1 items-center gap-3 py-2 pr-3 text-left hover:bg-surface-2/60"
              >
                <Folder className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{f.name}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
              </button>
            </li>
          ))}
          {listing.files.map((f) => (
            <li key={f.id} className="flex items-center">
              <Tick
                on={inherited || files.has(f.id)}
                disabled={inherited || busy}
                label={`Pick ${f.name}`}
                onClick={() => toggle('files', f.id)}
              />
              <span className="flex min-h-[3rem] min-w-0 flex-1 items-center gap-3 py-2 pr-3">
                <FileText className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{f.name}</span>
              </span>
            </li>
          ))}
          {!listing.folders.length && !listing.files.length && (
            <li className="px-3 py-4 text-sm text-ink-muted">Nothing here.</li>
          )}
        </ul>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-bg/95 pb-safe backdrop-blur">
        <div className="mx-auto flex max-w-[42rem] items-center gap-2 px-4 py-3">
          <span className="flex-1 text-xs text-ink-muted">
            {count ? `${count} picked` : 'Nothing picked'}
          </span>
          <Button onClick={leave} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void save()}>
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

function Tick({
  on,
  disabled,
  label,
  onClick,
}: {
  on: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-12 w-12 shrink-0 items-center justify-center disabled:opacity-60"
    >
      <span
        className={cn(
          'flex h-5 w-5 items-center justify-center rounded border',
          on ? 'border-accent-strong bg-accent-strong text-accent-ink' : 'border-line-strong',
        )}
      >
        {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
      </span>
    </button>
  );
}

function BackStep({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack);
  return null;
}
