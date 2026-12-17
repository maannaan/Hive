'use client';

import { useEffect, useState } from 'react';
import { hexPoints, HiveField } from './hive-field';
import { HiveWindow } from './hive-window';

const RING_COLORS = ['#ff5d45', '#6d78ff', '#f2b436', '#f3eadc'];
const COMB_COLORS = ['#ff5d45', '#6d78ff', '#f2b436', '#f3eadc'];

const STEPS = [
  { key: '01', title: 'Share the path', detail: 'ops/alpha.md arrives on the project.' },
  { key: '02', title: 'Cite the pack', detail: 'The answer keeps the file attached.' },
  { key: '03', title: 'Lock one draft', detail: 'Nothing is written before approval.' },
];

const RING_DOTS = Array.from({ length: 3 }, (_, ring) => {
  const count = 26 + ring * 12;
  const radius = 34 + ring * 16;
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + ring * 0.2;
    return {
      cx: (100 + Math.cos(angle) * radius).toFixed(2),
      cy: (100 + Math.sin(angle) * radius).toFixed(2),
      r: index % 5 === 0 ? '2.4' : '1.35',
      fill: RING_COLORS[(index + ring) % RING_COLORS.length]!,
    };
  });
}).flat();

const COMB = Array.from({ length: 5 }, (_, row) =>
  Array.from({ length: 9 }, (_, column) => ({
    x: 28 + column * 34 + (row % 2) * 17,
    y: 24 + row * 30,
    fill: COMB_COLORS[(row * 2 + column) % COMB_COLORS.length]!,
    delay: (row * 9 + column) * 0.07,
  })),
).flat();

export function HiveFront() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (media.matches) {
      setStep(STEPS.length - 1);
      return;
    }
    const timer = window.setInterval(() => {
      setStep((current) => (current + 1) % STEPS.length);
    }, 1600);
    return () => window.clearInterval(timer);
  }, []);

  const active = STEPS[step] ?? STEPS[0]!;

  return (
    <>
      <section className="hive-hero">
        <HiveField />
        <p className="hive-front-kicker">For the people allowed in</p>
        <h1 className="hive-mega">
          <span>Shared</span>
          <span>context,</span>
          <span className="hive-mega-blue">still authorized.</span>
        </h1>
        <div className="hive-hero-row">
          <p className="hive-hero-copy">
            Hive keeps the project pack, the citation, and the one approval on the same path. The
            console is a different door.
          </p>
          <svg
            className="hive-ring"
            viewBox="0 0 200 200"
            role="img"
            aria-label="Hive mark in motion"
          >
            <g className="hive-ring-spin">
              {RING_DOTS.map((dot, index) => (
                <circle key={index} cx={dot.cx} cy={dot.cy} r={dot.r} fill={dot.fill} />
              ))}
            </g>
            <polygon points={hexPoints(100, 100, 18)} className="hive-ring-core" />
          </svg>
        </div>
        <HiveWindow />
      </section>

      <section className="hive-poster" aria-hidden="true">
        <div className="hive-blob hive-blob-coral" />
        <div className="hive-blob hive-blob-blue" />
        <div className="hive-blob hive-blob-gold" />
        <div className="hive-halftone" />
        <svg className="hive-comb" viewBox="0 0 360 180">
          {COMB.map((cell, index) => (
            <polygon
              key={index}
              points={hexPoints(cell.x, cell.y, 15)}
              fill={cell.fill}
              className="hive-comb-cell"
              style={{ animationDelay: `${cell.delay}s` }}
            />
          ))}
        </svg>
        <div className="hive-slash" />
      </section>

      <section className="hive-swarm" id="loop" aria-label="Hive loop">
        <div>
          <p className="hive-front-kicker">The loop</p>
          <p className="hive-step-index">{active.key}</p>
          <h2 className="hive-step-title">{active.title}</h2>
          <p className="hive-step-detail">{active.detail}</p>
        </div>
        <div className="hive-swarm-stage">
          <svg className="hive-swarm-lines" viewBox="0 0 320 220" aria-hidden="true">
            <path d="M40 48 H150 V110 H270" />
            <path d="M40 168 H150 V110" />
          </svg>
          {[
            ['Workspace', 'ops/alpha.md'],
            ['Project', 'same path'],
            ['Pack', '1 / 16,384'],
            ['Draft', 'locked'],
          ].map(([label, value], index) => (
            <article
              key={label}
              className={index < (step === 2 ? 4 : step + 1) ? 'is-lit' : ''}
              data-node={index}
            >
              <p>{label}</p>
              <strong>{value}</strong>
            </article>
          ))}
        </div>
      </section>

      <div className="hive-marquee" aria-hidden="true">
        <div className="hive-marquee-track">
          {Array.from({ length: 2 }, (_, copy) => (
            <p key={copy}>
              authorized context · cited answer · one approval · exact path · draft summary ·
              membership still attached ·
            </p>
          ))}
        </div>
      </div>
    </>
  );
}
