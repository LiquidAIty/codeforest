// Entity: Application Shell
// Relationship: Renders the palette donut and selects the half-turn opposite with every chosen colour.
import type { KeyboardEvent } from 'react';
import { BUTTERFLY_WHEEL, butterflyOpposite, defaultTheme, type Theme } from './liquidFilm';

const CENTER = 88;
const OUTER = 84;
const INNER = 49;

function point(radius: number, angle: number): string {
  return `${(CENTER + Math.cos(angle) * radius).toFixed(2)} ${(CENTER + Math.sin(angle) * radius).toFixed(2)}`;
}

function wedge(index: number, count: number): string {
  const step = Math.PI * 2 / count;
  const start = -Math.PI / 2 + index * step + 0.018;
  const end = -Math.PI / 2 + (index + 1) * step - 0.018;
  return [
    `M ${point(OUTER, start)}`,
    `A ${OUTER} ${OUTER} 0 0 1 ${point(OUTER, end)}`,
    `L ${point(INNER, end)}`,
    `A ${INNER} ${INNER} 0 0 0 ${point(INNER, start)}`,
    'Z',
  ].join(' ');
}

export default function ButterflyWheel({ value, onChange }: {
  value: Theme;
  onChange: (value: Theme) => void;
}) {
  const count = BUTTERFLY_WHEEL.length;
  const active = BUTTERFLY_WHEEL.findIndex(colour => colour.color === value.dominant.toLowerCase());
  const opposite = active >= 0 ? butterflyOpposite(active) : -1;
  const nameOf = (colour: string) => {
    const value = colour.toLowerCase();
    if (value === defaultTheme.dominant) return 'Sea';
    if (value === defaultTheme.secondary) return 'Sun';
    return BUTTERFLY_WHEEL.find(item => item.color === value)?.name ?? colour.toUpperCase();
  };

  const select = (index: number) => {
    const next = BUTTERFLY_WHEEL[index];
    onChange({ dominant: next.color, secondary: BUTTERFLY_WHEEL[butterflyOpposite(index)].color });
  };
  const key = (event: KeyboardEvent<SVGPathElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % count;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else if (event.key === 'Enter' || event.key === ' ') next = index;
    if (next === null) return;
    event.preventDefault();
    select(next);
    const target = event.currentTarget.ownerSVGElement?.querySelector<SVGPathElement>(
      `[data-wheel-index="${next}"]`,
    );
    target?.focus();
  };
  const label = (index: number) =>
    `${BUTTERFLY_WHEEL[index].name} + ${BUTTERFLY_WHEEL[butterflyOpposite(index)].name}`;

  return (
    <div className="butterfly-wheel">
      <svg viewBox="0 0 176 176" role="radiogroup" aria-label="Atmosphere colours">
        <circle cx={CENTER} cy={CENTER} r={INNER - 2} className="butterfly-wheel-hub" />
        {BUTTERFLY_WHEEL.map((colour, index) => (
          <path
            key={colour.name}
            d={wedge(index, count)}
            fill={colour.color}
            className="butterfly-wheel-segment"
            data-wheel-index={index}
            data-state={index === active ? 'dominant' : index === opposite ? 'secondary' : undefined}
            role="radio"
            aria-label={label(index)}
            aria-checked={index === active}
            tabIndex={index === (active >= 0 ? active : 0) ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={event => key(event, index)}
          />
        ))}
        <circle cx={CENTER} cy={CENTER} r={INNER - 1} className="butterfly-wheel-outline" />
      </svg>
      <div className="butterfly-wheel-readout" aria-live="polite">
        <span><i style={{ background: value.dominant }} />{nameOf(value.dominant)}</span>
        <span aria-hidden="true">↔</span>
        <span><i style={{ background: value.secondary }} />{nameOf(value.secondary)}</span>
      </div>
    </div>
  );
}
