import { ChevronRight, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorNote, Loading } from '../../../components/ui/misc';
import { errorMessage } from '../../../lib/apiFetch';
import { formatAgo } from '../../../lib/dates';
import { reviewStateOf, requestedOf, type ReviewState } from '../access';
import { useMiniappState } from '../api';
import { MiniappFrame } from '../Frame';
import { REVIEW_STATE_LABEL } from '../labels';
import { MiniappIcon } from '../MiniappIcon';
import { MINIAPPS } from '../registry';
import type { MiniappDefinition } from '../sdk/types';
import { useReviews } from './api';

const GROUPS: { title: string; states: ReviewState[] }[] = [
  { title: 'Waiting for review', states: ['new', 'update'] },
  { title: 'In the Store', states: ['published', 'update-rejected'] },
  { title: 'Taken out of the Store', states: ['unpublished'] },
  { title: 'Turned down', states: ['rejected'] },
];

/** Review (reviewers only): every app in this build, grouped by where it stands. */
export default function ReviewListPage() {
  const state = useMiniappState();
  const canReview = !!state.data?.canReview;
  const reviews = useReviews(canReview);
  const back = { to: '/miniapps/store', label: 'Store' };
  const icon = <ShieldCheck className="h-6 w-6 text-accent" aria-hidden />;

  if (state.isLoading || (canReview && reviews.isLoading))
    return (
      <MiniappFrame title="Review" icon={icon} back={back}>
        <Loading />
      </MiniappFrame>
    );
  if (!canReview)
    return (
      <MiniappFrame title="Review" icon={icon} back={back}>
        <p className="text-sm text-ink-muted">Only the site’s admin reviews miniapps.</p>
      </MiniappFrame>
    );

  const byId = new Map((reviews.data ?? []).map((r) => [r.appId, r]));
  const rows = MINIAPPS.map((m) => ({ m, s: reviewStateOf(m, byId.get(m.id)) }));
  return (
    <MiniappFrame title="Review" icon={icon} back={back}>
      <p className="max-w-prose text-sm text-ink-muted">
        A miniapp reaches the Store only once you approve it, with the permissions you grant. A new
        version comes back here; the approved one keeps running until you decide.
      </p>
      {reviews.isError && (
        <div className="mt-6">
          <ErrorNote onRetry={() => void reviews.refetch()}>
            {errorMessage(reviews.error)}
          </ErrorNote>
        </div>
      )}
      <div className="mt-8 space-y-10">
        {GROUPS.map(({ title, states }) => {
          const items = rows.filter((r) => states.includes(r.s));
          if (!items.length) return null;
          return (
            <section key={title}>
              <h2 className="section-label mb-1">
                {title} <span className="ml-1 text-ink-faint">{items.length}</span>
              </h2>
              <ul className="divide-y divide-line/70">
                {items.map(({ m, s }) => (
                  <Row key={m.id} m={m} state={s} reviewedAt={byId.get(m.id)?.reviewedAt ?? null} />
                ))}
              </ul>
            </section>
          );
        })}
        {!MINIAPPS.length && <p className="text-sm text-ink-muted">There are no miniapps.</p>}
      </div>
    </MiniappFrame>
  );
}

function Row({
  m,
  state,
  reviewedAt,
}: {
  m: MiniappDefinition;
  state: ReviewState;
  reviewedAt: string | null;
}) {
  const waiting = state === 'new' || state === 'update';
  return (
    <li>
      <Link
        to={`/miniapps/review/${m.id}`}
        className="-mx-2 flex items-center gap-4 rounded px-2 py-3 hover:bg-surface/70 active:bg-surface"
      >
        <MiniappIcon {...m.icon} />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">
            {m.name}
            <span className="ml-2 text-xs font-normal text-ink-faint">{m.version}</span>
          </p>
          <p className="text-xs text-ink-faint">
            <span className={waiting ? 'text-warn' : undefined}>{REVIEW_STATE_LABEL[state]}</span>
            {' · '}
            {requestedOf(m).length} permission{requestedOf(m).length === 1 ? '' : 's'}
            {reviewedAt && ` · Decided ${formatAgo(reviewedAt)}`}
          </p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
      </Link>
    </li>
  );
}
