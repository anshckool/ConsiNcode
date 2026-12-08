import { formatShortDate } from '../lib/analytics';
import type { PaceFlowResult } from '../lib/paceFlow';

interface PaceFlowChartProps {
  paceFlow: PaceFlowResult;
  variant?: 'overview' | 'compact';
}

const STATUS_COLORS: Record<PaceFlowResult['status'], string> = {
  ahead: '#22C55E',
  on_track: '#FACC15',
  behind: '#EF4444',
};

export function PaceFlowChart({ paceFlow, variant = 'overview' }: PaceFlowChartProps) {
  const isCompact = variant === 'compact';
  const viewBox = isCompact ? '0 0 900 84' : '0 0 900 124';
  const svgClass = isCompact ? 'w-full h-20' : 'w-full h-32';
  const xStart = isCompact ? 24 : 40;
  const xEnd = isCompact ? 876 : 860;
  const xSpan = xEnd - xStart;
  const baselineY = isCompact ? 42 : 62;
  const maxOffset = isCompact ? 22 : 34;

  const statusColor = STATUS_COLORS[paceFlow.status];
  const ratio = paceFlow.hasPlan ? Math.min(1, Math.max(0.05, paceFlow.idealLine.todayProgressRatio)) : 0;
  const todayX = Math.round(xStart + ratio * xSpan);

  const points = paceFlow.points;
  const maxAbsDeviation = Math.max(
    1,
    Math.abs(paceFlow.deviation),
    ...points.map((p) => Math.abs(p.deviation)),
  );

  const polylinePoints =
    points.length > 0
      ? points
          .map((p) => {
            const x = Math.round(xStart + p.progressRatio * xSpan);
            const yOffset = (p.deviation / maxAbsDeviation) * maxOffset;
            const y = Math.round(baselineY - yOffset);
            return `${x},${y}`;
          })
          .join(' ')
      : `${xStart},${baselineY} ${todayX},${baselineY}`;

  const lastPoint = points[points.length - 1];
  const endX = lastPoint ? Math.round(xStart + lastPoint.progressRatio * xSpan) : todayX;
  const endY = lastPoint
    ? Math.round(baselineY - (lastPoint.deviation / maxAbsDeviation) * maxOffset)
    : baselineY;

  const targetDateLabel = formatShortDate(paceFlow.idealLine.targetDate) ?? paceFlow.idealLine.targetDate;
  const unitSuffix = paceFlow.unit === 'minutes' ? 'm' : '';
  const idealLabel = `Today (Ideal: ${paceFlow.idealToday}${unitSuffix})`;
  const actualLabel = `Actual: ${paceFlow.actualToday}${unitSuffix} (${paceFlow.statusLabel})`;

  if (!paceFlow.hasPlan) {
    return (
      <svg viewBox={viewBox} className={svgClass} role="img" aria-label="No active study plan baseline">
        <line x1={xStart} y1={baselineY} x2={xEnd} y2={baselineY} stroke="#3F3F46" strokeWidth="2" />
        <line x1={xStart} y1={baselineY - 6} x2={xStart} y2={baselineY + 6} stroke="#3F3F46" strokeWidth="2" />
        <line x1={xEnd} y1={baselineY - 6} x2={xEnd} y2={baselineY + 6} stroke="#3F3F46" strokeWidth="2" />
        <text
          x={450}
          y={baselineY - 14}
          fill="#929093"
          fontSize="11"
          fontFamily="Instrument Sans, sans-serif"
          textAnchor="middle"
        >
          Set a study plan to track Ideal vs. Actual Pace Flow
        </text>
      </svg>
    );
  }

  return (
    <svg
      viewBox={viewBox}
      className={svgClass}
      role="img"
      aria-label="Horizontal ideal baseline and actual progress branch"
    >
      {/* Horizontal Ideal Line (Baseline) */}
      <line x1={xStart} y1={baselineY} x2={xEnd} y2={baselineY} stroke="#3F3F46" strokeWidth="2" />

      {/* Start / Interval / Target Ticks */}
      <line
        x1={xStart}
        y1={baselineY - 5}
        x2={xStart}
        y2={baselineY + 5}
        stroke="#3F3F46"
        strokeWidth="2"
      />
      {!isCompact ? (
        <>
          <line
            x1={Math.round(xStart + xSpan * 0.25)}
            y1={baselineY - 4}
            x2={Math.round(xStart + xSpan * 0.25)}
            y2={baselineY + 4}
            stroke="#3F3F46"
            strokeWidth="1"
          />
          <line
            x1={Math.round(xStart + xSpan * 0.75)}
            y1={baselineY - 4}
            x2={Math.round(xStart + xSpan * 0.75)}
            y2={baselineY + 4}
            stroke="#3F3F46"
            strokeWidth="1"
          />
        </>
      ) : null}
      <line
        x1={xEnd}
        y1={baselineY - 5}
        x2={xEnd}
        y2={baselineY + 5}
        stroke="#3F3F46"
        strokeWidth="2"
      />

      {/* Vertical Tick for Today's Ideal Checkpoint */}
      <line
        x1={todayX}
        y1={baselineY - 12}
        x2={todayX}
        y2={baselineY + 12}
        stroke="#929093"
        strokeWidth="2"
      />

      {/* Baseline Labels */}
      <text
        x={xStart}
        y={baselineY + (isCompact ? 24 : 24)}
        fill="#929093"
        fontSize="11"
        fontFamily="Instrument Sans, sans-serif"
        textAnchor="start"
      >
        {isCompact ? 'Start' : 'Day 1'}
      </text>
      <text
        x={todayX}
        y={
          paceFlow.status === 'ahead'
            ? baselineY + (isCompact ? 24 : 24)
            : baselineY - (isCompact ? 20 : 24)
        }
        fill="#929093"
        fontSize="11"
        fontFamily="Spline Sans Mono, monospace"
        textAnchor="middle"
      >
        {idealLabel}
      </text>
      <text
        x={xEnd}
        y={baselineY + (isCompact ? 24 : 24)}
        fill="#929093"
        fontSize="11"
        fontFamily="Instrument Sans, sans-serif"
        textAnchor="end"
      >
        {isCompact ? 'Target' : `Target (${targetDateLabel})`}
      </text>

      {/* Thin Vertical Dashed Gap Connector */}
      {Math.abs(endY - baselineY) >= 4 ? (
        <line
          x1={endX}
          y1={baselineY}
          x2={endX}
          y2={endY}
          stroke={statusColor}
          strokeWidth="1.5"
          strokeDasharray="3 3"
        />
      ) : null}

      {/* Actual Progress Branch */}
      <polyline
        points={polylinePoints}
        fill="none"
        stroke={statusColor}
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Current Position Node */}
      <circle
        cx={endX}
        cy={endY}
        r={isCompact ? 4.5 : 5}
        fill={statusColor}
        stroke="#121214"
        strokeWidth="2"
      />

      {/* Current Position Label on Overview */}
      {!isCompact ? (
        <text
          x={endX > xEnd - 180 ? endX - 14 : endX + 14}
          y={endY + 4}
          fill={statusColor}
          fontSize="11"
          fontFamily="Spline Sans Mono, monospace"
          textAnchor={endX > xEnd - 180 ? 'end' : 'start'}
        >
          {actualLabel}
        </text>
      ) : null}
    </svg>
  );
}
