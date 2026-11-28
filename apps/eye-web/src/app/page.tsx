import { ConnectionStatus } from '../components/connection-status';

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="max-w-2xl">
        <p className="text-sm uppercase tracking-[0.22em] text-[color:var(--hive-honey)]">Hive</p>
        <h2 className="mt-3 text-5xl leading-tight text-[color:var(--hive-forest)]">
          Universal intelligence, clearly orchestrated.
        </h2>
        <p className="mt-4 text-lg text-[color:rgba(20,32,27,0.78)]">
          Eye is the first user-facing application on Hive. This foundation shows API connectivity
          and placeholders for projects and tasks — no direct database access from Eye.
        </p>
      </section>

      <ConnectionStatus />

      <section id="projects" className="space-y-3">
        <h3 className="text-2xl text-[color:var(--hive-forest)]">Projects</h3>
        <p className="text-sm text-[color:rgba(20,32,27,0.7)]">
          Project overview placeholder. Future milestones will load tenant-scoped projects through
          the Hive API.
        </p>
        <div className="rounded-xl border border-dashed border-[color:rgba(20,32,27,0.2)] bg-white/50 p-5 text-sm">
          No projects loaded yet.
        </div>
      </section>

      <section id="tasks" className="space-y-3">
        <h3 className="text-2xl text-[color:var(--hive-forest)]">Tasks</h3>
        <p className="text-sm text-[color:rgba(20,32,27,0.7)]">
          Task overview placeholder. Durable task state lives in Hive (PostgreSQL + Temporal), not
          in Eye memory.
        </p>
        <div className="rounded-xl border border-dashed border-[color:rgba(20,32,27,0.2)] bg-white/50 p-5 text-sm">
          No tasks loaded yet.
        </div>
      </section>
    </div>
  );
}
