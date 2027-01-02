// Entity: Application Shell
// Relationship: Renders the 29-section, three-band Lunar Bioluminescence picker and exposes every section to pointer and keyboard selection.
import type { KeyboardEvent } from 'react';
import { BUTTERFLY_WHEEL, WHEEL_SECTIONS, wheelSectionAt, type Theme } from './liquidFilm';

const CENTER = 100;
const BANDS = [
  { from: 28, to: 50, field: 'atmosphere' as const },
  { from: 50, to: 72, field: 'film' as const },
  { from: 72, to: 94, field: 'illumination' as const },
];

function point(radius: number, angle: number): string {
  return `${(CENTER + Math.cos(angle) * radius).toFixed(2)} ${(CENTER + Math.sin(angle) * radius).toFixed(2)}`;
}

function band(index: number, from: number, to: number): string {
  const step = Math.PI * 2 / WHEEL_SECTIONS;
  const start = -Math.PI / 2 + index * step + 0.008;
  const end = -Math.PI / 2 + (index + 1) * step - 0.008;
  return [
    `M ${point(to, start)}`,
    `A ${to} ${to} 0 0 1 ${point(to, end)}`,
    `L ${point(from, end)}`,
    `A ${from} ${from} 0 0 0 ${point(from, start)}`,
    'Z',
  ].join(' ');
}

export default function ButterflyWheel({ value, onChange }: {
  value: Theme;
  onChange: (position: number) => void;
}) {
  const active = wheelSectionAt(value.position);
  const select = (index: number) => onChange(BUTTERFLY_WHEEL[index].position);
  const key = (event: KeyboardEvent<SVGGElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % WHEEL_SECTIONS;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + WHEEL_SECTIONS) % WHEEL_SECTIONS;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = WHEEL_SECTIONS - 1;
    else if (event.key === 'Enter' || event.key === ' ') next = index;
    if (next === null) return;
    event.preventDefault();
    select(next);
    event.currentTarget.ownerSVGElement?.querySelector<SVGGElement>(`[data-wheel-index="${next}"]`)?.focus();
  };
  return (
    <div className="butterfly-wheel">
      <svg viewBox="0 0 200 200" role="radiogroup" aria-label="ButterflyWheel lunar sections">
        <circle cx={CENTER} cy={CENTER} r="27" className="butterfly-wheel-hub" />
        {BUTTERFLY_WHEEL.map((sample, index) => (
          <g key={sample.section}
            className="butterfly-wheel-section"
            data-wheel-index={index}
            data-state={index === active ? 'dominant' : undefined}
            role="radio"
            aria-label={`Section ${sample.displaySection} of ${WHEEL_SECTIONS}: ${sample.name} to ${sample.nextName}`}
            aria-checked={index === active}
            tabIndex={index === active ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={event => key(event, index)}>
            {BANDS.map(bandStyle => <path key={bandStyle.field} d={band(index, bandStyle.from, bandStyle.to)}
              fill={sample[bandStyle.field]} className="butterfly-wheel-band" />)}
          </g>
        ))}
        {Array.from({ length: WHEEL_SECTIONS }, (_, index) => {
          const angle = -Math.PI / 2 + (index + 0.5) * (Math.PI * 2 / WHEEL_SECTIONS);
          const [x, y] = point(97, angle).split(' ').map(Number);
          return <circle key={index} cx={x} cy={y} r={index === active ? 2 : 0.9}
            className="butterfly-wheel-tick" data-active={index === active ? 'true' : undefined} />;
        })}
        <circle cx={CENTER} cy={CENTER} r="96" className="butterfly-wheel-outline" />
      </svg>
    </div>
  );
}
