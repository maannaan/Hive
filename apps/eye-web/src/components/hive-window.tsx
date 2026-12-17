'use client';

import { useEffect, useState } from 'react';
import { HiveMark } from './hive-mark';

const SCREENS = [
  {
    id: 'path',
    key: '01',
    tone: 'coral',
    label: 'Path',
    meta: 'ops/alpha.md',
    title: 'Share the path',
    lines: [
      { who: 'Project', text: 'ops/alpha.md arrived on the project.' },
      { who: 'Hive', text: 'The path stays attached to this membership.' },
    ],
  },
  {
    id: 'pack',
    key: '02',
    tone: 'blue',
    label: 'Pack',
    meta: '1 / 16,384',
    title: 'Cite the pack',
    lines: [
      { who: 'Project', text: 'Pack the authorized context for this path.' },
      { who: 'Hive', text: 'The answer cites ops/alpha.md. Nothing else is pulled in.' },
    ],
  },
  {
    id: 'draft',
    key: '03',
    tone: 'gold',
    label: 'Draft',
    meta: 'locked',
    title: 'Lock one draft',
    lines: [
      { who: 'Project', text: 'A draft summary is waiting on the same path.' },
      { who: 'Hive', text: 'Held for one approval. Nothing is written before it.' },
    ],
  },
] as const;

export function HiveWindow() {
  const [screen, setScreen] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (media.matches) {
      setScreen(SCREENS.length - 1);
      return;
    }
    if (paused) return;
    const timer = window.setInterval(() => {
      setScreen((current) => (current + 1) % SCREENS.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [paused]);

  const active = SCREENS[screen] ?? SCREENS[0];

  return (
    <section
      className="hive-window"
      aria-label="Hive project window"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setPaused(false);
      }}
    >
      <div className="hive-window-bar">
        <span className="hive-window-lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <HiveMark className="hive-logo hive-logo-sm" />
        <strong>Hive</strong>
        <span className="hive-window-path">{active.meta}</span>
      </div>
      <div className="hive-window-body">
        <div className="hive-window-side" role="tablist" aria-label="Project screens">
          {SCREENS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={index === screen}
              data-tone={item.tone}
              className={index === screen ? 'is-on' : undefined}
              onClick={() => setScreen(index)}
            >
              <span>{item.label}</span>
              <strong>{item.meta}</strong>
            </button>
          ))}
        </div>
        <div className="hive-window-stage" key={active.id} role="tabpanel">
          <p className="hive-front-kicker">{active.key}</p>
          <h2>{active.title}</h2>
          <div className="hive-window-lines">
            {active.lines.map((line, index) => (
              <p
                key={line.who}
                className="hive-window-line"
                data-tone={index === 1 ? active.tone : 'cream'}
                style={{ animationDelay: `${0.12 + index * 0.42}s` }}
              >
                <span>{line.who}</span>
                {line.text}
              </p>
            ))}
          </div>
          <div className="hive-window-composer" aria-hidden="true">
            <span>
              Hold for approval
              <i className="hive-window-caret" />
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
