import { AlertTriangle, Shield, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type {
  MiniappPermission,
  MiniappPermissionInfo,
  MiniappPermissionTier,
} from '../../../../shared/types';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/cn';
import { MiniappIcon } from './MiniappIcon';
import { usePermissionCatalog } from './review/api';
import { Switch } from './review/PermissionList';
import type { MiniappDefinition } from './sdk/types';

/**
 * Asking the owner, as a phone does: a sheet when an app is first opened (what it can't work
 * without, and what else it asks for), and a prompt when a feature first needs a permission.
 * The look follows the most dangerous permission asked: sensitive is calm, system amber, kernel
 * red with a warning.
 */

const RANK: Record<MiniappPermissionTier, number> = {
  normal: 0,
  sensitive: 1,
  system: 2,
  kernel: 3,
};

const LOOK: Record<
  Exclude<MiniappPermissionTier, 'normal'>,
  { icon: typeof Shield; tone: string; ring: string; allow: string; warning: string | null }
> = {
  sensitive: {
    icon: Shield,
    tone: 'text-accent',
    ring: 'border-accent/40 bg-accent/10',
    allow: 'bg-accent-strong text-accent-ink hover:bg-accent-strong/85',
    warning: null,
  },
  system: {
    icon: ShieldAlert,
    tone: 'text-warn',
    ring: 'border-warn/40 bg-warn/10',
    allow: 'bg-warn text-bg hover:bg-warn/85',
    warning: 'It will see what the site records about your miniapps.',
  },
  kernel: {
    icon: AlertTriangle,
    tone: 'text-bad',
    ring: 'border-bad/50 bg-bad/10',
    allow: 'bg-bad text-white hover:bg-bad/85',
    warning:
      'Kernel access: it can reach into your other miniapps and change them. Allow it only if you trust this app completely.',
  },
};

function lookOf(tiers: MiniappPermissionTier[]) {
  const top = tiers.reduce<MiniappPermissionTier>(
    (a, t) => (RANK[t] > RANK[a] ? t : a),
    'sensitive',
  );
  return LOOK[top === 'normal' ? 'sensitive' : top];
}

function useInfo() {
  const catalog = usePermissionCatalog();
  const byId = new Map((catalog.data?.permissions ?? []).map((p) => [p.id, p]));
  return {
    ready: !!catalog.data,
    of: (p: MiniappPermission): MiniappPermissionInfo =>
      byId.get(p) ?? { id: p, tier: 'kernel', label: p, description: '' },
  };
}

/** One permission: a tier mark, what it allows and the app's own reason. */
function Item({
  info,
  reason,
  right,
}: {
  info: MiniappPermissionInfo;
  reason?: string;
  right?: ReactNode;
}) {
  const look = LOOK[info.tier === 'normal' ? 'sensitive' : info.tier];
  const Icon = look.icon;
  return (
    <li className="flex gap-3 py-3">
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', look.tone)} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink">{info.label}</p>
        {info.description && <p className="mt-0.5 text-xs text-ink-muted">{info.description}</p>}
        {reason && (
          <p className="mt-1 text-xs text-ink-muted">
            <span className="text-ink-faint">Why: </span>
            {reason}
          </p>
        )}
      </div>
      {right}
    </li>
  );
}

function Head({
  def,
  title,
  look,
}: {
  def: MiniappDefinition;
  title: string;
  look: (typeof LOOK)['kernel'];
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 pt-6 text-center">
      <MiniappIcon {...def.icon} app={def} size="md" />
      <h2 className="font-serif text-xl leading-snug text-ink">{title}</h2>
      {look.warning && (
        <p
          className={cn(
            'flex gap-2 rounded-md border px-3 py-2 text-left text-xs text-ink',
            look.ring,
          )}
        >
          <AlertTriangle className={cn('mt-px h-4 w-4 shrink-0', look.tone)} aria-hidden />
          {look.warning}
        </p>
      )}
    </div>
  );
}

/**
 * Shown when an app is opened with permissions still to answer. What it can't work without has
 * no switch: allowing opens the app, leaving goes back to the screen and asks again next time.
 * The others each have a switch, on to start with (most apps need them to work well).
 */
export function LaunchSheet({
  def,
  required,
  also,
  onAnswer,
  onLeave,
  busy,
}: {
  def: MiniappDefinition;
  required: MiniappPermission[];
  also: MiniappPermission[];
  onAnswer: (consent: Partial<Record<MiniappPermission, boolean>>) => void;
  onLeave: () => void;
  busy: boolean;
}) {
  const info = useInfo();
  const [on, setOn] = useState<Partial<Record<MiniappPermission, boolean>>>({});
  const isOn = (p: MiniappPermission) => on[p] ?? true;
  const look = lookOf([...required, ...also.filter(isOn)].map((p) => info.of(p).tier));
  const normal = Object.keys(def.permissions).filter(
    (p) => info.ready && info.of(p as MiniappPermission).tier === 'normal',
  ) as MiniappPermission[];
  const answer = () =>
    onAnswer({
      ...Object.fromEntries(required.map((p) => [p, true])),
      ...Object.fromEntries(also.map((p) => [p, isOn(p)])),
    });

  return (
    <Dialog
      open
      onClose={onLeave}
      title={`${def.name} asks for permissions`}
      hideTitle
      placement="center"
      history={false}
    >
      {!info.ready ? (
        <div className="h-64" />
      ) : (
        <>
          <div className="max-h-[70dvh] overflow-y-auto">
            <Head
              def={def}
              look={look}
              title={
                required.length ? `${def.name} needs your permission` : `Allow ${def.name} to…`
              }
            />
            <div className="px-5 pb-2">
              {!!required.length && (
                <section className="mt-5">
                  <h3 className="section-label">Needed to work</h3>
                  <p className="mt-1 text-xs text-ink-faint">
                    It can’t work without these. Allow them, or leave and don’t use it.
                  </p>
                  <ul className="divide-y divide-line/70">
                    {required.map((p) => (
                      <Item key={p} info={info.of(p)} reason={def.permissions[p]} />
                    ))}
                  </ul>
                </section>
              )}
              {!!also.length && (
                <section className="mt-5">
                  <h3 className="section-label">
                    {required.length ? 'It also asks to' : 'It asks to'}
                  </h3>
                  <p className="mt-1 text-xs text-ink-faint">
                    It works best with these. Turn off any you’d rather not allow.
                  </p>
                  <ul className="divide-y divide-line/70">
                    {also.map((p) => (
                      <Item
                        key={p}
                        info={info.of(p)}
                        reason={def.permissions[p]}
                        right={
                          <Switch
                            on={isOn(p)}
                            label={`Allow ${info.of(p).label}`}
                            onChange={(v) => setOn((o) => ({ ...o, [p]: v }))}
                          />
                        }
                      />
                    ))}
                  </ul>
                </section>
              )}
              {!!normal.length && (
                <p className="mt-4 text-xs text-ink-faint">
                  Comes with the app, nothing to answer:{' '}
                  {normal.map((p) => info.of(p).label.toLowerCase()).join(', ')}.
                </p>
              )}
              <p className="mt-2 text-xs text-ink-faint">
                You can change these any time on its Store page or in Settings.
              </p>
            </div>
          </div>
          <div className="flex gap-2 border-t border-line p-3">
            <button
              type="button"
              onClick={onLeave}
              className="h-10 flex-1 rounded border border-line-strong bg-surface-2 text-sm font-medium text-ink hover:bg-surface-2/70"
            >
              {required.length ? 'Don’t allow' : 'Not now'}
            </button>
            <button
              type="button"
              onClick={answer}
              disabled={busy}
              className={cn(
                'h-10 flex-1 rounded text-sm font-medium disabled:opacity-60',
                look.allow,
              )}
            >
              {required.length ? 'Allow and open' : 'Continue'}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Asked when a feature first needs a permission (`useAskPermission`). */
export function AskPrompt({
  def,
  permission,
  onAnswer,
  onDismiss,
  busy,
}: {
  def: MiniappDefinition;
  permission: MiniappPermission;
  onAnswer: (allowed: boolean) => void;
  onDismiss: () => void;
  busy: boolean;
}) {
  const info = useInfo();
  const p = info.of(permission);
  const look = lookOf([p.tier]);
  return (
    <Dialog open onClose={onDismiss} title={`Allow ${def.name}?`} hideTitle placement="center">
      {!info.ready ? (
        <div className="h-48" />
      ) : (
        <>
          <Head def={def} look={look} title={`Allow ${def.name} to ${p.label.toLowerCase()}?`} />
          <div className="px-5 pb-4 pt-3 text-center">
            {p.description && <p className="text-sm text-ink-muted">{p.description}</p>}
            {def.permissions[permission] && (
              <p className="mt-2 text-xs text-ink-muted">
                <span className="text-ink-faint">Why: </span>
                {def.permissions[permission]}
              </p>
            )}
          </div>
          <div className="flex gap-2 border-t border-line p-3">
            <button
              type="button"
              onClick={() => onAnswer(false)}
              disabled={busy}
              className="h-10 flex-1 rounded border border-line-strong bg-surface-2 text-sm font-medium text-ink hover:bg-surface-2/70"
            >
              Don’t allow
            </button>
            <button
              type="button"
              onClick={() => onAnswer(true)}
              disabled={busy}
              className={cn(
                'h-10 flex-1 rounded text-sm font-medium disabled:opacity-60',
                look.allow,
              )}
            >
              Allow
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
