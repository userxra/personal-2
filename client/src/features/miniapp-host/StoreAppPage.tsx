import { Link, useParams } from 'react-router-dom';
import type { MiniappPermission } from '../../../../shared/types';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Checkbox';
import { Loading } from '../../components/ui/misc';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/apiFetch';
import {
  askKindOf,
  entryOf,
  grantsOf,
  isLive,
  needsConsent,
  requestedOf,
  reviewGrantsOf,
  statusOf,
} from './access';
import { useDeleteData, useMiniappState, useSetConsent, useSetInstall, useSetLayout } from './api';
import { baseKeys, keysToSave, screenTiles, widgetKey } from './layout';
import { MiniappFrame } from './Frame';
import { CATEGORY_LABEL } from './labels';
import { MiniappIcon } from './MiniappIcon';
import { miniappById } from './registry';
import { PermissionList } from './review/PermissionList';
import { MiniappRuntime } from './Runtime';

/**
 * One miniapp's Store page: a large header, get or open it, what it does, what it may do, its
 * widget and its data.
 */
export default function StoreAppPage() {
  const { appId = '' } = useParams();
  const m = miniappById(appId);
  const state = useMiniappState();
  const setInstall = useSetInstall();
  const setLayout = useSetLayout();
  const deleteData = useDeleteData();
  const setConsent = useSetConsent();
  const confirm = useConfirm();
  const toast = useToast();
  const back = { to: '/miniapps/store', label: 'Store' };

  if (!m)
    return (
      <MiniappFrame title="Not found" back={back}>
        <p className="text-sm text-ink-muted">There is no miniapp called “{appId}”.</p>
      </MiniappFrame>
    );
  if (state.isLoading)
    return (
      <MiniappFrame title={m.name} back={back} hideTitle>
        <Loading />
      </MiniappFrame>
    );

  const install = state.data?.apps[m.id];
  const enabled = !!install?.enabled;
  const change = (patch: { enabled?: boolean; onHome?: boolean }, message: string) =>
    setInstall.mutate(
      { id: m.id, patch },
      {
        onSuccess: () => toast({ message }),
        onError: (err) => toast({ message: errorMessage(err), tone: 'error' }),
      },
    );
  const live = isLive(m, state.data);
  const system = !!state.data?.catalog[m.id]?.system;
  const status = statusOf(m, state.data);
  const grants = grantsOf(m, state.data);
  const reviewed = reviewGrantsOf(m, state.data);
  const consent = install?.consent ?? {};
  // The owner answers for an app on their screen, above the normal tier (system apps: never).
  const answerable = (p: MiniappPermission) =>
    enabled && live && !system && reviewed.has(p) && needsConsent(state.data, p);
  const approved = entryOf(m, state.data);
  // A widget only for an app granted one.
  const Widget = grants.has('app.widget') ? m.Widget : undefined;
  const visible = screenTiles(state.data).map((t) => t.key);
  const saved = baseKeys(state.data);
  const onScreen = visible.includes(widgetKey(m.id));

  return (
    <MiniappFrame title={m.name} back={back} hideTitle>
      {/* Header */}
      <div className="flex items-center gap-5">
        <MiniappIcon {...m.icon} size="lg" />
        <div className="min-w-0">
          <h1 className="page-title">{m.name}</h1>
          <p className="mt-1 text-sm text-ink-faint">
            {system ? 'System app' : CATEGORY_LABEL[m.category]}
            {Widget && ' · Widget'}
            {live && enabled && <span className="text-ok"> · On your screen</span>}
          </p>
          <p className="mt-0.5 text-xs text-ink-faint">
            Version {status === 'update' && approved?.version ? approved.version : m.version} · By{' '}
            {m.author}
          </p>
        </div>
      </div>

      {!live && (
        <p className="mt-6 rounded-md border border-line bg-surface px-4 py-3 text-sm text-ink-muted">
          {status === 'waiting'
            ? 'This app is waiting for review and isn’t in the Store yet.'
            : status === 'rejected'
              ? 'This app wasn’t approved for the Store.'
              : 'This app was taken out of the Store.'}
          {enabled && ' It stays on your account, with its data, and comes back as it was.'}{' '}
          {state.data?.canReview && (
            <Link to={`/miniapps/review/${m.id}`} className="text-accent hover:underline">
              Open it in Review
            </Link>
          )}
        </p>
      )}
      {status === 'update' && state.data?.canReview && (
        <p className="mt-6 text-sm text-ink-muted">
          Version {m.version} is waiting for review.{' '}
          <Link to={`/miniapps/review/${m.id}`} className="text-accent hover:underline">
            Review it
          </Link>
        </p>
      )}

      {/* Get / Open */}
      {live && (
        <div className="mt-6 flex gap-2">
          {enabled ? (
            <>
              <Link
                to={`/miniapps/${m.id}`}
                className="inline-flex h-10 flex-1 items-center justify-center rounded bg-accent-strong px-4 text-sm font-medium text-accent-ink hover:bg-accent-strong/85 active:bg-accent-strong/75"
              >
                Open
              </Link>
              {system ? (
                <p className="flex flex-1 items-center justify-center text-center text-xs text-ink-faint">
                  Pre-installed: system apps can’t be removed
                </p>
              ) : (
                <Button
                  className="flex-1"
                  onClick={() => change({ enabled: false }, `${m.name} removed from your screen`)}
                >
                  Remove
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="primary"
              className="flex-1"
              busy={setInstall.isPending}
              onClick={() => change({ enabled: true }, `${m.name} added to your screen`)}
            >
              Get
            </Button>
          )}
        </div>
      )}
      {live && enabled && Widget && (
        <div className="mt-4 space-y-3">
          <ToggleRow
            checked={!!install?.onHome}
            label="Show the widget on Home"
            onChange={(on) =>
              change({ onHome: on }, on ? 'Widget added to Home' : 'Widget removed from Home')
            }
          />
          <ToggleRow
            checked={onScreen}
            label="Show the widget on the miniapps screen"
            onChange={(on) => {
              const key = widgetKey(m.id);
              setLayout.mutate(
                on
                  ? { layout: keysToSave(saved, [key, ...visible]) }
                  : {
                      layout: keysToSave(
                        saved,
                        visible.filter((k) => k !== key),
                        [key],
                      ),
                    },
                {
                  onSuccess: () =>
                    toast({
                      message: on
                        ? 'Widget added to the miniapps screen'
                        : 'Widget removed from the miniapps screen',
                    }),
                  onError: (err) => toast({ message: errorMessage(err), tone: 'error' }),
                },
              );
            }}
          />
        </div>
      )}

      {/* About */}
      <section className="mt-10">
        <h2 className="section-label mb-3">About this app</h2>
        <p className="text-[0.9375rem] leading-7 text-ink">{m.description}</p>
        {m.about && m.about.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-6 text-ink-muted marker:text-ink-faint">
            {m.about.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </section>

      {/* Permissions */}
      <section className="mt-10">
        <h2 className="section-label mb-3">What it may do</h2>
        {enabled && live && !system && (
          <p className="mb-4 text-sm text-ink-muted">
            A tick: granted in review. A switch: your own answer, beyond the normal tier.
          </p>
        )}
        <PermissionList
          requested={requestedOf(m)}
          reasons={m.permissions}
          granted={reviewed}
          askOf={system ? undefined : (p) => askKindOf(m, p)}
          answers={{
            of: (p) =>
              answerable(p)
                ? consent[p] === undefined
                  ? null
                  : consent[p] === 'granted'
                : undefined,
            onChange: (p, on) =>
              setConsent.mutate(
                { id: m.id, consent: { [p]: on } },
                { onError: (err) => toast({ message: errorMessage(err), tone: 'error' }) },
              ),
            busy: setConsent.isPending,
          }}
        />
        {system && (
          <p className="mt-3 text-xs text-ink-faint">
            A system app comes with the site and holds what review granted it.
          </p>
        )}
      </section>

      {/* Widget preview */}
      {Widget && (
        <section className="mt-10">
          <h2 className="section-label mb-3">Widget</h2>
          <div
            aria-hidden
            // A picture of the widget, not a working one (React 18's types lack `inert`).
            ref={(el) => el?.setAttribute('inert', '')}
            className="pointer-events-none select-none rounded-md border border-line bg-surface p-3"
          >
            <MiniappRuntime definition={m} place="widget">
              <Widget />
            </MiniappRuntime>
          </div>
        </section>
      )}

      {/* Data */}
      {(install?.hasData || m.dataUse) && (
        <section className="mt-10">
          <h2 className="section-label mb-3">Data</h2>
          {m.dataUse && <p className="text-sm text-ink-muted">{m.dataUse}</p>}
          {install?.hasData && (
            <>
              <p className="mt-2 text-sm text-ink-muted">
                Your data is saved to your account
                {enabled && live
                  ? '.'
                  : ', and kept while the app is off your screen: getting it again brings it back.'}
              </p>
              <button
                type="button"
                className="mt-2 text-sm text-bad hover:underline"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete ${m.name}'s data?`,
                    message: 'Everything it saved, and any files it keeps, is deleted for good.',
                    confirmLabel: 'Delete data',
                    danger: true,
                  });
                  if (ok)
                    deleteData.mutate(m.id, {
                      onSuccess: () => toast({ message: 'Data deleted' }),
                      onError: (err) => toast({ message: errorMessage(err), tone: 'error' }),
                    });
                }}
              >
                Delete data
              </button>
            </>
          )}
        </section>
      )}
    </MiniappFrame>
  );
}

/** A checkbox with its label; the whole row toggles it. */
function ToggleRow({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <label
      className="flex cursor-pointer select-none items-center gap-3 text-sm text-ink-muted"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('[role=checkbox]')) return;
        onChange(!checked);
      }}
    >
      <Checkbox checked={checked} onChange={onChange} label={label} />
      {label}
    </label>
  );
}
