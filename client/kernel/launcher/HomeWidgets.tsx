import { enabledApps, Link, may, MiniappIcon, MiniappHost, useMiniappState } from '@miniapp/kernel';

/** Widgets of the miniapps whose "Widget on Home" is on. Nothing at all when there are none. */
export default function HomeWidgets() {
  const state = useMiniappState();
  const apps = enabledApps(state.data).filter(
    (a) => a.widget && state.data?.apps[a.id]?.onHome && may(a, state.data, 'app.widget'),
  );
  if (!apps.length) return null;
  return (
    <section aria-label="Widgets" className="space-y-3">
      {apps.map((a) => {
        return (
          <div key={a.id} className="rounded-md border border-line bg-surface">
            <Link
              to={`/miniapps/${a.id}`}
              className="flex items-center gap-2 border-b border-line/70 px-3 py-2 text-2xs font-medium uppercase tracking-[0.12em] text-ink-faint hover:text-ink"
            >
              <MiniappIcon {...a.icon} app={a} size="xs" />
              {a.name}
            </Link>
            <div className="p-3">
              <MiniappHost app={a} place="widget" layout="widget" />
            </div>
          </div>
        );
      })}
    </section>
  );
}
