import React from 'react';

interface WeeklyClockProps {
  completed: number;
  target: number;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const WeeklyClock: React.FC<WeeklyClockProps> = ({ completed, target }) => {
  const safeTarget = Math.max(1, target);
  const ratio = Math.min(1, completed / safeTarget);
  const filledSegments = Math.min(safeTarget, completed);
  const cx = 64;
  const cy = 64;
  const r = 49;
  const strokeWidth = 10;

  // Hand angle: 0 at 12 o'clock, full circle at target
  const handAngle = ratio * 360;

  const showContinuous = safeTarget > 12;
  const gapDeg = safeTarget === 1 ? 0 : Math.min(9, 48 / safeTarget);

  return (
    <svg
      viewBox="0 0 128 128"
      className="h-24 w-24 sm:h-36 sm:w-36"
      role="img"
      aria-label={`${completed} of ${safeTarget} tasks completed this week`}
    >
      <defs>
        <filter id="weekly-clock-cyan-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="0" stdDeviation="2.6" floodColor="#42C5EB" floodOpacity="0.48" />
        </filter>
      </defs>

      {showContinuous ? (
        <>
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#34343C"
            strokeWidth={strokeWidth}
          />
          {ratio > 0 &&
            (ratio >= 1 ? (
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="#42C5EB"
                strokeWidth={strokeWidth}
                filter="url(#weekly-clock-cyan-glow)"
                style={{ transition: 'stroke 320ms ease' }}
              />
            ) : (
              <path
                d={arcPath(cx, cy, r, 0, Math.min(359.9, ratio * 360))}
                fill="none"
                stroke="#42C5EB"
                strokeWidth={strokeWidth}
                strokeLinecap="butt"
                filter="url(#weekly-clock-cyan-glow)"
                style={{ transition: 'stroke 320ms ease' }}
              />
            ))}
        </>
      ) : (
        Array.from({ length: safeTarget }).map((_, i) => {
          const step = 360 / safeTarget;
          const startAngle = i * step + gapDeg / 2;
          const endAngle = (i + 1) * step - gapDeg / 2;
          const isFilled = i < filledSegments;
          if (safeTarget === 1) {
            return (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={isFilled ? '#42C5EB' : '#34343C'}
                strokeWidth={strokeWidth}
                filter={isFilled ? 'url(#weekly-clock-cyan-glow)' : undefined}
                style={{ transition: 'stroke 320ms ease' }}
              />
            );
          }
          return (
            <path
              key={i}
              d={arcPath(cx, cy, r, startAngle, endAngle)}
              fill="none"
              stroke={isFilled ? '#42C5EB' : '#34343C'}
              strokeWidth={strokeWidth}
              strokeLinecap="butt"
              filter={isFilled ? 'url(#weekly-clock-cyan-glow)' : undefined}
              style={{ transition: 'stroke 320ms ease' }}
            />
          );
        })
      )}

      {/* Clock hand matching Neon Home reference */}
      <g
        style={{
          transform: `rotate(${handAngle}deg)`,
          transformOrigin: `${cx}px ${cy}px`,
          transition: 'transform 520ms cubic-bezier(0.22, 1.12, 0.36, 1)',
        }}
      >
        <line
          x1={cx}
          y1={cy}
          x2={cx}
          y2={cy - 31}
          stroke="#F5F4F1"
          strokeWidth={4.5}
          strokeLinecap="round"
        />
      </g>
      <circle cx={cx} cy={cy} r={5.5} fill="#F5F4F1" />
    </svg>
  );
};
