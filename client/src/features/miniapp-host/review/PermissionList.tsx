import { Check, Minus } from 'lucide-react';
import type {
  MiniappPermission,
  MiniappPermissionInfo,
  MiniappPermissionTier,
} from '../../../../../shared/types';
import { Checkbox } from '../../../components/ui/Checkbox';
import { cn } from '../../../lib/cn';
import type { AskKind } from '../access';
import { usePermissionCatalog } from './api';

const TIER_ORDER: MiniappPermissionTier[] = ['normal', 'sensitive', 'system', 'kernel'];
const TIER_TONE: Record<MiniappPermissionTier, string> = {
  normal: 'text-ink-faint',
  sensitive: 'text-accent',
  system: 'text-warn',
  kernel: 'text-bad',
};

export const tierOf = (info: MiniappPermissionInfo[] | undefined, p: MiniappPermission) =>
  info?.find((i) => i.id === p)?.tier ?? 'normal';

/** When the owner is asked for a permission, in a few words. */
export const ASK_LABEL: Record<AskKind | 'auto', string> = {
  required: 'Needed to work',
  launch: 'Asked at first launch',
  whenUsed: 'Asked when used',
  auto: 'Comes with the app',
};

/**
 * An app's permissions grouped by tier, highest last, each with what it allows and the app's
 * own reason. Read-only (granted or not), or with a checkbox each (Review). The owner's own
 * answers are Settings' (`kernel.permissions`), never the site's.
 */
export function PermissionList({
  requested,
  reasons,
  granted,
  onToggle,
  isNew,
  askOf,
  hosts,
  approvedHosts,
}: {
  requested: MiniappPermission[];
  reasons: Partial<Record<MiniappPermission, string>>;
  /** With `app.internet`: the web addresses it lists (shown under that permission). */
  hosts?: string[];
  /** Those approved before (new ones are marked). */
  approvedHosts?: string[];
  granted: ReadonlySet<MiniappPermission>;
  /** Given: each row has a checkbox (Review). */
  onToggle?: (p: MiniappPermission, on: boolean) => void;
  /** Marks permissions the approved version didn't ask for. */
  isNew?: (p: MiniappPermission) => boolean;
  /** Tags each row with when the owner is asked for it (normal ones come with the app). */
  askOf?: (p: MiniappPermission) => AskKind;
}) {
  const catalog = usePermissionCatalog();
  const info = catalog.data?.permissions;
  if (!requested.length)
    return <p className="text-sm text-ink-muted">It asks for no permissions.</p>;
  const groups = TIER_ORDER.map((tier) => ({
    tier,
    items: requested.filter((p) => tierOf(info, p) === tier),
  })).filter((g) => g.items.length);

  return (
    <div className="space-y-5">
      {groups.map(({ tier, items }) => (
        <div key={tier}>
          <p className={cn('text-2xs font-medium uppercase tracking-[0.12em]', TIER_TONE[tier])}>
            {catalog.data?.tiers[tier].label ?? tier}
            <span className="ml-2 normal-case tracking-normal text-ink-faint">
              {catalog.data?.tiers[tier].description}
            </span>
          </p>
          <ul className="mt-2 divide-y divide-line/70 rounded-md border border-line">
            {items.map((p) => {
              const i = info?.find((x) => x.id === p);
              const on = granted.has(p);
              return (
                <li key={p} className="flex gap-3 px-3 py-3">
                  <div className="pt-0.5">
                    {onToggle ? (
                      <Checkbox
                        checked={on}
                        onChange={(v) => onToggle(p, v)}
                        label={`Grant ${i?.label ?? p}`}
                      />
                    ) : on ? (
                      <Check className="h-4 w-4 text-ok" aria-label="Granted" />
                    ) : (
                      <Minus className="h-4 w-4 text-ink-faint" aria-label="Not granted" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink">
                      {i?.label ?? p}
                      <code className="ml-2 font-mono text-2xs text-ink-faint">{p}</code>
                      {isNew?.(p) && (
                        <span className="ml-2 rounded-sm bg-warn/15 px-1.5 py-0.5 text-2xs text-warn">
                          New
                        </span>
                      )}
                      {!onToggle && !on && (
                        <span className="ml-2 text-2xs text-ink-faint">Not granted</span>
                      )}
                    </p>
                    {askOf && (onToggle || on) && (
                      <p className="mt-1">
                        <span
                          className={cn(
                            'rounded-sm px-1.5 py-0.5 text-2xs',
                            tier === 'normal'
                              ? 'bg-surface-2 text-ink-faint'
                              : askOf(p) === 'required'
                                ? 'bg-accent/15 text-accent'
                                : 'bg-surface-2 text-ink-muted',
                          )}
                        >
                          {ASK_LABEL[tier === 'normal' ? 'auto' : askOf(p)]}
                        </span>
                      </p>
                    )}
                    {i && <p className="mt-0.5 text-xs text-ink-muted">{i.description}</p>}
                    {reasons[p] && (
                      <p className="mt-1 text-xs text-ink-muted">
                        <span className="text-ink-faint">The app says: </span>
                        {reasons[p]}
                      </p>
                    )}
                    {p === 'app.internet' && (
                      <div className="mt-1.5 text-xs text-ink-muted">
                        <span className="text-ink-faint">Only these web addresses: </span>
                        {hosts?.length ? (
                          hosts.map((h, n) => (
                            <span key={h}>
                              {n > 0 && ', '}
                              <code className="whitespace-nowrap font-mono text-ink">{h}</code>
                              {approvedHosts && !approvedHosts.includes(h) && (
                                <span className="ml-1 rounded-sm bg-warn/15 px-1 text-2xs text-warn">
                                  New
                                </span>
                              )}
                            </span>
                          ))
                        ) : (
                          <span className="text-bad">none listed</span>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
