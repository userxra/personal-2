import { Link, useNavigate, useParams } from 'react-router-dom';
import { Page } from '../../components/shell/PageHeader';
import { Loading } from '../../components/ui/misc';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/apiFetch';
import { launchAsk, may, statusOf } from './access';
import { useMiniappState, useSetConsent } from './api';
import { LaunchSheet } from './Consent';
import { MiniappFrame } from './Frame';
import { MiniappIcon } from './MiniappIcon';
import { miniappById } from './registry';
import { MiniappRuntime } from './Runtime';

/** One miniapp, full screen (with the site's navigation around it). */
export default function MiniappScreen() {
  const { appId = '' } = useParams();
  const def = miniappById(appId);
  const state = useMiniappState();
  const setConsent = useSetConsent();
  const navigate = useNavigate();
  const toast = useToast();

  if (!def)
    return (
      <MiniappFrame title="Not found">
        <p className="text-sm text-ink-muted">There is no miniapp called “{appId}”.</p>
      </MiniappFrame>
    );

  const icon = <MiniappIcon {...def.icon} app={def} size="sm" />;
  if (state.isLoading)
    return (
      <MiniappFrame title={def.name} icon={icon}>
        <Loading />
      </MiniappFrame>
    );
  const status = statusOf(def, state.data);
  if (status !== 'published' && status !== 'update')
    return (
      <MiniappFrame title={def.name} icon={icon}>
        <p className="text-sm text-ink-muted">
          {status === 'waiting'
            ? `${def.name} is waiting for review, so it isn’t in the Store yet.`
            : status === 'rejected'
              ? `${def.name} wasn’t approved for the Store.`
              : `${def.name} was taken out of the Store.`}{' '}
          {state.data?.apps[def.id]?.enabled &&
            'It stays on your account with its data, and comes back as it was once it is published. '}
          {state.data?.canReview && (
            <Link to={`/miniapps/review/${def.id}`} className="text-accent hover:underline">
              Open it in Review
            </Link>
          )}
        </p>
      </MiniappFrame>
    );
  if (!state.data?.apps[def.id]?.enabled)
    return (
      <MiniappFrame title={def.name} icon={icon}>
        <p className="text-sm text-ink-muted">
          {def.name} isn’t on your miniapps screen.{' '}
          <Link to="/miniapps/store" className="text-accent hover:underline">
            Get it in the Store
          </Link>
          .
        </p>
      </MiniappFrame>
    );

  // First opening (or a permission it can't work without was turned off): ask before it runs.
  const ask = launchAsk(def, state.data);
  if (ask)
    return (
      <MiniappFrame title={def.name} icon={icon}>
        <div className="h-64" />
        <LaunchSheet
          def={def}
          required={ask.required}
          also={ask.also}
          busy={setConsent.isPending}
          onLeave={() => navigate('/miniapps')}
          onAnswer={(consent) =>
            setConsent.mutate(
              { id: def.id, consent },
              { onError: (err) => toast({ message: errorMessage(err), tone: 'error' }) },
            )
          }
        />
      </MiniappFrame>
    );

  const App = def.App;
  if (def.fullScreen && may(def, state.data, 'app.fullScreen'))
    return (
      <Page width="narrow">
        <MiniappRuntime definition={def} place="app">
          <App />
        </MiniappRuntime>
      </Page>
    );
  return (
    <MiniappFrame title={def.name} icon={icon}>
      <MiniappRuntime definition={def} place="app">
        <App />
      </MiniappRuntime>
    </MiniappFrame>
  );
}
