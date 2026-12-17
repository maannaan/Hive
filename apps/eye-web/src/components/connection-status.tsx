import { fetchHiveHealth, getHiveApiUrl } from '../lib/hive-api';

export async function ConnectionStatus({ variant = 'panel' }: { variant?: 'panel' | 'dot' }) {
  const apiUrl = getHiveApiUrl();

  try {
    const health = await fetchHiveHealth();
    if (variant === 'dot') {
      return (
        <p className="hive-status" title={`Connected · ${health.service}`}>
          <span className="hive-dot" data-state="ok" />
          <span>hive-api</span>
        </p>
      );
    }

    return (
      <section className="hive-panel p-6">
        <p className="hive-kicker">Connection</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Connected to Hive</h2>
        <p className="mt-2 text-sm text-[color:var(--hive-muted)]">
          API health is{' '}
          <strong className="font-mono text-[color:var(--hive-bone)]">{health.status}</strong> for
          service <code>{health.service}</code>.
        </p>
        <p className="mt-3 flex items-center gap-2 font-mono text-xs text-[color:var(--hive-muted)]">
          <span className="hive-dot" data-state="ok" />
          {apiUrl}
        </p>
      </section>
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown connection error';
    if (variant === 'dot') {
      return (
        <p className="hive-status" title={message}>
          <span className="hive-dot" data-state="down" />
          <span>hive-api</span>
        </p>
      );
    }

    return (
      <section className="hive-panel border-[color:rgba(212,137,111,0.45)] p-6">
        <p className="hive-kicker text-[color:var(--hive-clay)]">Connection</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--hive-clay)]">
          Hive unreachable
        </h2>
        <p className="mt-2 text-sm text-[color:var(--hive-muted)]">{message}</p>
        <p className="mt-3 flex items-center gap-2 font-mono text-xs text-[color:var(--hive-muted)]">
          <span className="hive-dot" data-state="down" />
          {apiUrl}
        </p>
      </section>
    );
  }
}
