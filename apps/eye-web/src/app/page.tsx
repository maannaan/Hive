import { ConnectionStatus } from '../components/connection-status';
import { HiveFront } from '../components/hive-front';
import { HiveMark } from '../components/hive-mark';

export default function HomePage() {
  return (
    <div className="hive-front">
      <header className="hive-front-bar">
        <a href="/" className="hive-brand">
          <HiveMark />
          <span>Hive</span>
        </a>
        <nav className="hive-front-nav">
          <a href="#loop">Loop</a>
          <a href="/console" className="hive-enter">
            Enter console
          </a>
        </nav>
        <ConnectionStatus variant="dot" />
      </header>
      <HiveFront />
      <section className="hive-door">
        <HiveMark className="hive-logo hive-logo-lg" />
        <h2>The console is the other door.</h2>
        <p>Sign in there to open organizations, projects, and the authorized pack.</p>
        <a href="/console" className="hive-enter hive-enter-lg">
          Enter console
        </a>
      </section>
    </div>
  );
}
