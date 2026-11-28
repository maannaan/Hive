import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Eye — Hive',
  description: 'Eye is the user-facing application built on Hive.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="min-h-screen">
          <header className="border-b border-[color:rgba(20,32,27,0.12)] px-6 py-4 backdrop-blur">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-6">
              <div>
                <p className="text-xs uppercase tracking-[0.24em] text-[color:var(--hive-moss)]">
                  Built on Hive
                </p>
                <h1 className="text-3xl font-semibold tracking-tight text-[color:var(--hive-forest)]">
                  Eye
                </h1>
              </div>
              <nav className="flex gap-4 text-sm text-[color:var(--hive-ink)]">
                <a href="/">Overview</a>
                <a href="/#organizations">Organizations</a>
                <a href="/#projects">Projects</a>
                <a href="/#workspaces">Workspaces</a>
              </nav>
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
        </div>
      </body>
    </html>
  );
}
