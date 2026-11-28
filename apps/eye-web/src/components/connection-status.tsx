import { fetchHiveHealth, getHiveApiUrl } from '../lib/hive-api';

export async function ConnectionStatus() {
  const apiUrl = getHiveApiUrl();

  try {
    const health = await fetchHiveHealth();
    return (
      <section className="rounded-2xl border border-[color:rgba(31,77,58,0.2)] bg-white/70 p-6 shadow-sm">
        <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--hive-moss)]">
          Connection
        </p>
        <h2 className="mt-2 text-2xl text-[color:var(--hive-forest)]">Connected to Hive</h2>
        <p className="mt-2 text-sm text-[color:rgba(20,32,27,0.75)]">
          API health is <strong>{health.status}</strong> for service <code>{health.service}</code>.
        </p>
        <p className="mt-3 text-xs text-[color:rgba(20,32,27,0.55)]">Endpoint: {apiUrl}</p>
      </section>
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown connection error';
    return (
      <section className="rounded-2xl border border-[color:rgba(140,60,40,0.25)] bg-white/70 p-6 shadow-sm">
        <p className="text-xs uppercase tracking-[0.2em] text-[color:#8c3c28]">Connection</p>
        <h2 className="mt-2 text-2xl text-[color:#8c3c28]">Hive unreachable</h2>
        <p className="mt-2 text-sm text-[color:rgba(20,32,27,0.75)]">{message}</p>
        <p className="mt-3 text-xs text-[color:rgba(20,32,27,0.55)]">Tried: {apiUrl}</p>
      </section>
    );
  }
}
