import type { Metadata } from 'next';
import { ConnectionStatus } from '../../components/connection-status';
import { HiveField } from '../../components/hive-field';
import { HiveMark } from '../../components/hive-mark';
import { IdentityConsole } from '../../components/identity-console';

export const metadata: Metadata = {
  title: 'Console — Hive',
};

export default function ConsolePage() {
  return (
    <div className="hive-front">
      <header className="hive-front-bar">
        <a href="/" className="hive-brand">
          <HiveMark />
          <span>Hive</span>
        </a>
        <nav className="hive-front-nav">
          <a href="/">Front</a>
          <ConnectionStatus variant="dot" />
        </nav>
      </header>
      <HiveField className="hive-page-field" />
      <main className="hive-console-main">
        <div className="hive-connection">
          <ConnectionStatus />
        </div>
        <IdentityConsole />
      </main>
    </div>
  );
}
