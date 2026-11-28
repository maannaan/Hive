import { ConnectionStatus } from '../components/connection-status';
import { IdentityConsole } from '../components/identity-console';

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="max-w-2xl">
        <p className="text-sm uppercase tracking-[0.22em] text-[color:var(--hive-honey)]">Hive</p>
        <h2 className="mt-3 text-5xl leading-tight text-[color:var(--hive-forest)]">
          Organizations, projects, and trusted workspaces.
        </h2>
        <p className="mt-4 text-lg text-[color:rgba(20,32,27,0.78)]">
          Milestone 1 establishes ownership and enrollment boundaries before shared context is
          collected. Eye talks only to the Hive API.
        </p>
      </section>

      <ConnectionStatus />
      <IdentityConsole />
    </div>
  );
}
