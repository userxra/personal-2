import { AlertTriangle, Check, FlaskConical, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  MiniappData,
  MiniappManifestSnapshot,
  MiniappPermission,
  MiniappReview,
  MiniappReviewDecision,
} from '../../../../../shared/types';
import { Button } from '../../../components/ui/Button';
import { Textarea } from '../../../components/ui/Field';
import { ErrorNote, Loading } from '../../../components/ui/misc';
import { useConfirm } from '../../../context/ConfirmContext';
import { useToast } from '../../../context/ToastContext';
import { apiFetch, errorMessage } from '../../../lib/apiFetch';
import { formatExact } from '../../../lib/dates';
import { cn } from '../../../lib/cn';
import { askKindOf, requestedOf, reviewStateOf } from '../access';
import { useMiniappState } from '../api';
import { MiniappFrame } from '../Frame';
import { CATEGORY_LABEL, REVIEW_STATE_LABEL } from '../labels';
import { MiniappIcon } from '../MiniappIcon';
import { miniappById } from '../registry';
import { FrameHost } from '../frame/FrameHost';
import type { AppManifest } from '../registry';
import { usePermissionCatalog, useReviews, useDecide } from './api';
import { inspect, type Inspection } from './inspect';
import { PermissionList, tierOf } from './PermissionList';

const ACTION_LABEL: Record<MiniappReview['history'][number]['action'], string> = {
  published: 'Published',
  rejected: 'Turned down',
  unpublished: 'Taken out of the Store',
  permissions: 'Permissions changed',
};

/**
 * One app in Review: what it is, what it asks for (grant each or not), a trial run with exactly
 * those grants, what its code does, its history, and the decision.
 */
export default function ReviewAppPage() {
  const { appId = '' } = useParams();
  const m = miniappById(appId);
  const state = useMiniappState();
  const canReview = !!state.data?.canReview;
  const reviews = useReviews(canReview);
  const back = { to: '/miniapps/review', label: 'Review' };

  if (!m)
    return (
      <MiniappFrame title="Not found" back={back}>
        <p className="text-sm text-ink-muted">
          There is no miniapp called “{appId}” in this build.
        </p>
      </MiniappFrame>
    );
  if (state.isLoading || (canReview && reviews.isLoading))
    return (
      <MiniappFrame title={m.name} back={back} hideTitle>
        <Loading />
      </MiniappFrame>
    );
  if (!canReview)
    return (
      <MiniappFrame title={m.name} back={back}>
        <p className="text-sm text-ink-muted">Only the site’s admin reviews miniapps.</p>
      </MiniappFrame>
    );
  if (reviews.isError)
    return (
      <MiniappFrame title={m.name} back={back}>
        <ErrorNote onRetry={() => void reviews.refetch()}>{errorMessage(reviews.error)}</ErrorNote>
      </MiniappFrame>
    );
  const review = reviews.data?.find((r) => r.appId === m.id) ?? null;
  return <Review key={m.id} m={m} review={review} back={back} />;
}

function Review({
  m,
  review,
  back,
}: {
  m: AppManifest;
  review: MiniappReview | null;
  back: { to: string; label: string };
}) {
  const state = useMiniappState();
  const catalog = usePermissionCatalog();
  const confirm = useConfirm();
  const toast = useToast();
  const decide = useDecide(m.id);
  const requested = requestedOf(m);
  const status = reviewStateOf(m, review);
  const info = catalog.data?.permissions;

  // Ticked to start with: what was granted before; for an app never granted anything, the
  // normal tier only (everything higher is the reviewer's explicit choice).
  const initial = useMemo(() => {
    if (review && review.status === 'published')
      return new Set(review.granted.filter((p) => requested.includes(p)));
    return new Set(requested.filter((p) => tierOf(info, p) === 'normal'));
    // Recomputed when the record or the tier list arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review, info]);
  const [grants, setGrants] = useState<Set<MiniappPermission>>(initial);
  useEffect(() => setGrants(initial), [initial]);
  const [note, setNote] = useState('');
  const [trial, setTrial] = useState(false);

  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [inspectError, setInspectError] = useState<unknown>(null);
  useEffect(() => {
    let live = true;
    inspect(m).then(
      (r) => live && setInspection(r),
      (err) => live && setInspectError(err),
    );
    return () => {
      live = false;
    };
  }, [m]);

  const toggle = (p: MiniappPermission, on: boolean) =>
    setGrants((g) => {
      const next = new Set(g);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });
  const grantKey = [...grants].sort().join();
  const isNew = (p: MiniappPermission) =>
    !!review && review.status === 'published' && !review.requested.includes(p);
  const highest = requested
    .filter((p) => grants.has(p))
    .map((p) => tierOf(info, p))
    .sort((a, b) => (catalog.data?.tiers[b].rank ?? 0) - (catalog.data?.tiers[a].rank ?? 0))[0];

  const manifest: MiniappManifestSnapshot = {
    name: m.name,
    version: m.version,
    description: m.description,
    category: m.category,
    author: m.author,
    reasons: m.permissions,
    fingerprint: inspection?.fingerprint ?? null,
    ...(m.system && { system: true }),
    ...(m.required?.length && { required: m.required }),
    ...(m.askWhenUsed?.length && { askWhenUsed: m.askWhenUsed }),
    ...(m.hosts?.length && { hosts: m.hosts }),
  };
  const sameCode =
    review?.manifest.fingerprint && inspection?.fingerprint
      ? review.manifest.fingerprint === inspection.fingerprint
      : null;

  const send = async (action: MiniappReviewDecision['action']) => {
    const granted = action === 'publish' ? requested.filter((p) => grants.has(p)) : [];
    if (action === 'publish') {
      const problems = (inspection?.forbidden.length ?? 0) + (inspection?.escapes.length ?? 0);
      const high = granted.filter((p) => tierOf(info, p) !== 'normal');
      if (problems || high.length) {
        const ok = await confirm({
          title: `Publish ${m.name}?`,
          message: [
            problems
              ? `The code check found ${problems} thing${problems === 1 ? '' : 's'} miniapps shouldn't do.`
              : '',
            high.length
              ? `It gets ${high.length} permission${high.length === 1 ? '' : 's'} above the normal tier: ${high.join(', ')}.`
              : '',
          ]
            .filter(Boolean)
            .join(' '),
          confirmLabel: 'Publish',
          danger: highest === 'kernel' || problems > 0,
        });
        if (!ok) return;
      }
    }
    if (action === 'unpublish') {
      const ok = await confirm({
        title: `Take ${m.name} out of the Store?`,
        message:
          'It leaves the Store and every screen at once. Install state and data are kept: publish it again and it comes back as it was.',
        confirmLabel: 'Take out',
        danger: true,
      });
      if (!ok) return;
    }
    decide.mutate(
      { action, manifest, requested, granted, note: note.trim() },
      {
        onSuccess: () => {
          setNote('');
          toast({
            message:
              action === 'publish'
                ? `${m.name} is in the Store`
                : action === 'reject'
                  ? `${m.name} turned down`
                  : `${m.name} taken out of the Store`,
          });
        },
        onError: (err) => toast({ message: errorMessage(err), tone: 'error' }),
      },
    );
  };

  const install = state.data?.apps[m.id];
  const changedGrants =
    review?.status === 'published' &&
    [...grants].sort().join() !==
      review.granted
        .filter((p) => requested.includes(p))
        .sort()
        .join();

  return (
    <MiniappFrame title={m.name} back={back} hideTitle>
      {/* Header */}
      <div className="flex items-center gap-5">
        <MiniappIcon {...m.icon} size="lg" />
        <div className="min-w-0">
          <h1 className="page-title">{m.name}</h1>
          <p className="mt-1 text-sm text-ink-faint">
            <span className={cn(status === 'new' || status === 'update' ? 'text-warn' : undefined)}>
              {REVIEW_STATE_LABEL[status]}
            </span>
            {' · '}Version {m.version}
            {review?.version && review.version !== m.version && ` (approved: ${review.version})`}
          </p>
        </div>
      </div>

      {/* Overview */}
      <Section title="Overview">
        <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
          <Meta label="Id">
            <code className="font-mono text-xs">{m.id}</code>
          </Meta>
          <Meta label="Category">{CATEGORY_LABEL[m.category]}</Meta>
          <Meta label="Author">{m.author}</Meta>
          <Meta label="Version">{m.version}</Meta>
          {m.system && (
            <Meta label="Kind">
              <span className="text-warn">System app</span>
              <span className="text-ink-muted">
                {' '}
                · once published it is on every screen without being got from the Store, and can’t
                be removed
              </span>
            </Meta>
          )}
          <Meta label="Description">{m.description}</Meta>
          {m.dataUse && <Meta label="Data it keeps">{m.dataUse}</Meta>}
          <Meta label="Features">
            {[
              'Its own screen',
              m.widget && 'a widget',
              m.badge && 'a badge',
              m.liveIcon && 'a live icon',
              m.fullScreen && 'full screen',
            ]
              .filter(Boolean)
              .join(', ')}
          </Meta>
          <Meta label="On your account">
            {install?.enabled ? 'Installed' : 'Not installed'}
            {install?.hasData ? ', with saved data' : ''}
            {install?.onHome ? ', widget on Home' : ''}
          </Meta>
        </dl>
        {m.about && m.about.length > 0 && (
          <ul className="mt-4 list-disc space-y-1 pl-5 text-sm leading-6 text-ink-muted marker:text-ink-faint">
            {m.about.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </Section>

      {/* Permissions */}
      <Section title="Permissions">
        <p className="mb-4 text-sm text-ink-muted">
          Tick what it may do. Only ticked permissions work, for everyone, and the server checks
          each one again.
          {!m.system &&
            ' Above the normal tier, each owner is asked too: at first launch, or when a feature first uses it (the tag on each row).'}
        </p>
        <PermissionList
          requested={requested}
          reasons={m.permissions}
          hosts={m.hosts}
          approvedHosts={review?.status === 'published' ? (review.hosts ?? []) : undefined}
          granted={grants}
          onToggle={toggle}
          isNew={isNew}
          askOf={m.system ? undefined : (p) => askKindOf(m, p)}
        />
        {highest === 'kernel' && (
          <p className="mt-4 flex gap-2 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-ink">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-bad" aria-hidden />
            Kernel access lets it read and replace other apps’ data. Grant it only to an app whose
            code you have read.
          </p>
        )}
      </Section>

      {/* Trial run */}
      <Section title="Trial run">
        <p className="mb-3 text-sm text-ink-muted">
          The app as it would run with the permissions ticked above. It reads your saved data;
          nothing it changes is saved.
        </p>
        {!trial ? (
          <Button onClick={() => setTrial(true)}>
            <FlaskConical className="h-4 w-4" aria-hidden /> Start a trial run
          </Button>
        ) : (
          <div className="space-y-6">
            <div className="mx-auto max-w-[390px] overflow-hidden rounded-lg border border-line-strong">
              <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 px-3 py-1.5 text-2xs text-ink-faint">
                <span>Trial run · nothing is saved</span>
                <button
                  type="button"
                  onClick={() => setTrial(false)}
                  className="inline-flex items-center gap-1 rounded px-1 hover:text-ink"
                >
                  <X className="h-3 w-3" aria-hidden /> End
                </button>
              </div>
              {/* In its own sandboxed frame, as it runs for the owner. */}
              <FrameHost
                key={grantKey}
                app={m}
                place="app"
                layout="trial"
                trial={{ grants }}
                style={{ height: 'min(720px, 75vh)' }}
              />
            </div>
            {m.widget && (
              <div className="mx-auto max-w-[390px]">
                <p className="section-label mb-2">Widget</p>
                {grants.has('app.widget') ? (
                  <div className="rounded-md border border-line bg-surface p-3">
                    <FrameHost
                      key={grantKey}
                      app={m}
                      place="widget"
                      layout="widget"
                      trial={{ grants }}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-ink-faint">Not shown without “Show a widget”.</p>
                )}
              </div>
            )}
          </div>
        )}
      </Section>

      {/* Code */}
      <Section title="Code">
        {inspectError ? (
          <p className="text-sm text-bad">Couldn’t read its code: {errorMessage(inspectError)}</p>
        ) : !inspection ? (
          <Loading />
        ) : (
          <CodeReport m={m} r={inspection} sameCode={sameCode} />
        )}
      </Section>

      {/* Stored data */}
      <Section title="Stored data">
        <StoredData m={m} hasData={!!install?.hasData} />
      </Section>

      {/* History */}
      {review && review.history.length > 0 && (
        <Section title="History">
          <ol className="space-y-3 text-sm">
            {review.history.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                <p className="text-ink">
                  {ACTION_LABEL[h.action]} · {h.version}
                </p>
                <p className="text-xs text-ink-faint">
                  {formatExact(h.at)}
                  {h.action !== 'rejected' && h.action !== 'unpublished' && (
                    <> · Granted: {h.granted.length ? h.granted.join(', ') : 'nothing'}</>
                  )}
                </p>
                {h.note && <p className="mt-0.5 text-xs text-ink-muted">“{h.note}”</p>}
              </li>
            ))}
          </ol>
        </Section>
      )}

      {/* Decision */}
      <Section title="Decision">
        <label className="block text-sm text-ink-muted" htmlFor="review-note">
          Note (kept in the history)
        </label>
        <Textarea
          id="review-note"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1"
          placeholder="Optional"
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {status === 'published' ? (
            <>
              <Button
                variant="primary"
                disabled={!changedGrants || !inspection}
                busy={decide.isPending}
                onClick={() => void send('publish')}
              >
                <Check className="h-4 w-4" aria-hidden /> Save permissions
              </Button>
              <Button onClick={() => void send('unpublish')} disabled={decide.isPending}>
                Take out of the Store
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                disabled={!inspection}
                busy={decide.isPending}
                onClick={() => void send('publish')}
              >
                <Check className="h-4 w-4" aria-hidden />{' '}
                {status === 'unpublished' ? 'Publish again' : 'Approve and publish'}
              </Button>
              {status !== 'rejected' && status !== 'unpublished' && (
                <Button onClick={() => void send('reject')} disabled={decide.isPending}>
                  {status === 'update' ? 'Turn down this update' : 'Turn down'}
                </Button>
              )}
              {(status === 'update' || status === 'update-rejected') && (
                <Button onClick={() => void send('unpublish')} disabled={decide.isPending}>
                  Take out of the Store
                </Button>
              )}
            </>
          )}
        </div>
        {status === 'update' && (
          <p className="mt-3 text-xs text-ink-faint">
            Until you decide, version {review?.version} keeps running with what it was granted.
          </p>
        )}
        {status === 'published' && (
          <p className="mt-3 text-xs text-ink-faint">
            <Link to={`/miniapps/store/${m.id}`} className="text-accent hover:underline">
              Its Store page
            </Link>
          </p>
        )}
      </Section>
    </MiniappFrame>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="section-label mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-faint">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </>
  );
}

const kb = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

function CodeReport({
  m,
  r,
  sameCode,
}: {
  m: AppManifest;
  r: Inspection;
  sameCode: boolean | null;
}) {
  const clean = !r.forbidden.length && !r.escapes.length && !r.unasked.length;
  return (
    <div className="space-y-5 text-sm">
      <div>
        <p className={clean ? 'text-ok' : 'text-warn'}>
          {!clean
            ? 'The checks found things to look at (below).'
            : r.notable.length
              ? 'No problems found by the checks; a few things are worth a look (below).'
              : 'No problems found by the checks.'}
        </p>
        <p className="mt-1 text-xs text-ink-faint">
          Text checks of its source, not proof that it is safe. Miniapps run inside the site’s own
          page, so read code that asks for more than the normal tier.
        </p>
      </div>

      <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2">
        <Meta label="Size">
          {r.files.length} files, {r.totalLines.toLocaleString()} lines, {kb(r.totalBytes)}
        </Meta>
        <Meta label="Fingerprint">
          <code className="break-all font-mono text-2xs">{r.fingerprint ?? 'not available'}</code>
          {sameCode !== null && (
            <span className={cn('mt-0.5 block text-xs', sameCode ? 'text-ok' : 'text-warn')}>
              {sameCode
                ? 'The same code as when it was approved.'
                : 'The code changed since it was approved.'}
            </span>
          )}
        </Meta>
        <Meta label="Packages">{r.packages.join(', ') || 'none'}</Meta>
        <Meta label="Toolkit">
          <span className="font-mono text-xs">{r.toolkit.join(', ') || 'nothing'}</span>
        </Meta>
      </dl>

      {(r.forbidden.length > 0 || r.escapes.length > 0) && (
        <FindingList
          title="Not allowed in miniapps"
          tone="text-bad"
          items={[...r.escapes, ...r.forbidden]}
        />
      )}
      {r.notable.length > 0 && (
        <FindingList title="Worth a look" tone="text-warn" items={r.notable} />
      )}
      {r.unasked.length > 0 && (
        <div>
          <p className="font-medium text-warn">Uses permissions it doesn’t ask for</p>
          <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
            {r.unasked.map((u) => (
              <li key={u.permission}>
                <code className="font-mono">{u.permission}</code>: {u.because} (won’t work)
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.unused.length > 0 && (
        <p className="text-xs text-ink-muted">
          Asks for, with no sign of use in its code:{' '}
          <span className="font-mono">{r.unused.join(', ')}</span>
        </p>
      )}

      <details className="rounded-md border border-line">
        <summary className="cursor-pointer px-3 py-2 text-ink-muted hover:text-ink">Files</summary>
        <ul className="divide-y divide-line/70 border-t border-line font-mono text-xs">
          {r.files.map((f) => (
            <li key={f.path}>
              <details>
                <summary className="flex cursor-pointer gap-3 px-3 py-1.5 hover:bg-surface/70">
                  <span className="min-w-0 flex-1 truncate text-ink">{f.path}</span>
                  <span className="text-ink-faint">{f.lines} lines</span>
                  <span className="w-16 text-right text-ink-faint">{kb(f.bytes)}</span>
                </summary>
                <pre className="max-h-96 overflow-auto bg-surface-2 px-3 py-2 text-2xs leading-5 text-ink-muted">
                  {f.text}
                </pre>
              </details>
            </li>
          ))}
        </ul>
      </details>

      <details className="rounded-md border border-line">
        <summary className="cursor-pointer px-3 py-2 text-ink-muted hover:text-ink">
          What a fresh install starts with
        </summary>
        <pre className="max-h-72 overflow-auto border-t border-line bg-surface-2 px-3 py-2 font-mono text-2xs text-ink-muted">
          {JSON.stringify(m.initialData, null, 2)}
        </pre>
      </details>
    </div>
  );
}

function FindingList({
  title,
  tone,
  items,
}: {
  title: string;
  tone: string;
  items: { file: string; line: number; text: string; what: string }[];
}) {
  return (
    <div>
      <p className={cn('font-medium', tone)}>{title}</p>
      <ul className="mt-1 space-y-1 text-xs">
        {items.map((f, i) => (
          <li key={i}>
            <span className="text-ink">{f.what}</span>{' '}
            <span className="font-mono text-ink-faint">
              {f.file}:{f.line}
            </span>
            <code className="mt-0.5 block truncate font-mono text-2xs text-ink-muted">
              {f.text}
            </code>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What this account has saved for the app, on request (reviewers may read it in Review). */
function StoredData({ m, hasData }: { m: AppManifest; hasData: boolean }) {
  const [data, setData] = useState<MiniappData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  if (!hasData) return <p className="text-sm text-ink-muted">Nothing saved on your account.</p>;
  const json = data ? JSON.stringify(data.data, null, 2) : '';
  return (
    <div className="space-y-2 text-sm">
      <p className="text-ink-muted">
        Saved on your account. Review never changes it: taking the app out and publishing it again
        brings it back as it was.
      </p>
      {!data ? (
        <Button
          size="sm"
          busy={busy}
          onClick={() => {
            setBusy(true);
            apiFetch<MiniappData>(`/miniapps/apps/${m.id}/data`)
              .then(setData, setError)
              .finally(() => setBusy(false));
          }}
        >
          Show it
        </Button>
      ) : (
        <>
          <p className="text-xs text-ink-faint">
            {kb(new TextEncoder().encode(json).length)} · saved {data.rev} times
            {data.updatedAt && ` · last ${formatExact(data.updatedAt)}`}
          </p>
          <pre className="max-h-72 overflow-auto rounded-md border border-line bg-surface-2 px-3 py-2 font-mono text-2xs text-ink-muted">
            {json}
          </pre>
        </>
      )}
      {error ? <p className="text-bad">{errorMessage(error)}</p> : null}
    </div>
  );
}
