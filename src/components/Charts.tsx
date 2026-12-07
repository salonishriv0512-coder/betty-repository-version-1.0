import type { HourlyProductivityPoint, SubjectEnergySummary } from '../types/betty';

export function EnergyBalanceChart({
  summaries,
}: {
  summaries: SubjectEnergySummary[];
}) {
  if (summaries.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-[#8B95A5]">
        Log interactions with people and tasks to map what replenishes or exhausts you.
      </div>
    );
  }

  const displayed = summaries.slice(0, 8);
  const maxAbs = 5;

  return (
    <div className="space-y-3">
      {displayed.map((item) => {
        const pct = Math.min(100, Math.round((Math.abs(item.avgEnergyDelta) / maxAbs) * 100));
        const isPositive = item.avgEnergyDelta >= 0;
        const barColor = isPositive
          ? 'bg-[#22C55E]'
          : item.classification === 'exhausting'
            ? 'bg-[#EF4444]'
            : 'bg-[#F59E0B]';

        return (
          <div key={`${item.category}-${item.subject}`} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="font-medium text-[#ECEFF4] truncate">{item.subject}</span>
                <span className="text-xs text-[#8B95A5] shrink-0">
                  {item.category} · {item.occurrences}x
                </span>
              </div>
              <span
                className={`font-mono text-xs font-medium tabular-nums shrink-0 ${
                  isPositive
                    ? 'text-[#4ADE80]'
                    : item.classification === 'exhausting'
                      ? 'text-[#F87171]'
                      : 'text-[#FBBF24]'
                }`}
              >
                {item.avgEnergyDelta > 0 ? `+${item.avgEnergyDelta}` : item.avgEnergyDelta} energy
              </span>
            </div>

            <div className="grid grid-cols-2 gap-0.5 h-1.5 bg-[#19212E] rounded-full overflow-hidden">
              <div className="flex justify-end">
                {!isPositive && (
                  <div
                    className={`h-full ${barColor} rounded-l-full transition-all`}
                    style={{ width: `${pct}%` }}
                  />
                )}
              </div>
              <div className="flex justify-start">
                {isPositive && (
                  <div
                    className={`h-full ${barColor} rounded-r-full transition-all`}
                    style={{ width: `${pct}%` }}
                  />
                )}
              </div>
            </div>
          </div>
        );
      })}
      <div className="flex items-center justify-between pt-2 border-t border-[#1E2633] text-xs text-[#8B95A5] font-mono tabular-nums">
        <span>-5 Exhausting</span>
        <span>0 Baseline</span>
        <span>+5 Replenishing</span>
      </div>
    </div>
  );
}

export function HourlyProductivityChart({
  points,
}: {
  points: HourlyProductivityPoint[];
}) {
  const populated = points.filter((p) => p.sampleCount > 0);
  if (populated.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-[#8B95A5]">
        Log signals across different hours to calibrate your circadian focus curve.
      </div>
    );
  }

  const width = 640;
  const height = 180;
  const padX = 28;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = points.map((p, idx) => {
    const x = padX + (idx / Math.max(1, points.length - 1)) * innerW;
    const val = p.sampleCount > 0 ? p.avgProductivity : 5;
    const y = padY + innerH - (val / 10) * innerH;
    return { x, y, point: p };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-44 min-w-[480px]"
        role="img"
        aria-label="Hourly productivity curve across the workday"
      >
        {[2, 5, 8, 10].map((level) => {
          const y = padY + innerH - (level / 10) * innerH;
          return (
            <g key={level}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#1E2633"
                strokeDasharray="3 3"
              />
              <text
                x={6}
                y={y + 4}
                fontSize="10"
                fill="#8B95A5"
                fontFamily="JetBrains Mono, monospace"
              >
                {level}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="#C9A461" fillOpacity="0.12" />
        <path d={linePath} fill="none" stroke="#C9A461" strokeWidth="2.2" />

        {coords.map((c) => (
          <g key={c.point.hour}>
            {c.point.sampleCount > 0 && (
              <circle
                cx={c.x}
                cy={c.y}
                r="4"
                fill="#11161F"
                stroke="#C9A461"
                strokeWidth="2"
              />
            )}
            {c.point.hour % 2 === 1 && (
              <text
                x={c.x}
                y={height - 3}
                textAnchor="middle"
                fontSize="10"
                fill="#8B95A5"
                fontFamily="JetBrains Mono, monospace"
              >
                {String(c.point.hour).padStart(2, '0')}h
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
