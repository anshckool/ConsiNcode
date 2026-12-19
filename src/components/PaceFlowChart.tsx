import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { getLocalDateYYYYMMDD } from '../services/trackerService';
import type { PaceFlowResult, PaceSeriesPoint, PaceStatus } from '../lib/paceFlow';

export interface PaceFlowChartProps {
  paceFlow: PaceFlowResult;
  variant?: 'overview' | 'compact';
  playlistTitle?: string;
  headerControls?: ReactNode;
}

type BranchKind = 'sacred' | 'ahead' | 'behind';

interface MappedPoint {
  x: number;
  y: number;
  point: PaceSeriesPoint;
}

interface CurveVertex {
  x: number;
  y: number;
  deviation: number;
}

interface BranchRun {
  kind: BranchKind;
  vertices: CurveVertex[];
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const STATUS_STYLE: Record<
  PaceStatus,
  {
    color: string;
    textClass: string;
    badgeClass: string;
  }
> = {
  ahead: {
    color: '#FACC15',
    textClass: 'text-primary',
    badgeClass: 'bg-primary text-on-primary bp-pill',
  },
  on_track: {
    color: '#93C5FD',
    textClass: 'text-on-surface',
    badgeClass: 'bg-surface text-on-surface bp-pill',
  },
  behind: {
    color: '#F87171',
    textClass: 'text-red-400',
    badgeClass: 'bg-bp-blue text-white bp-pill',
  },
  completed_early: {
    color: '#22C55E',
    textClass: 'text-success',
    badgeClass: 'bg-success text-on-success bp-pill',
  },
  completed_on_time: {
    color: '#22C55E',
    textClass: 'text-success',
    badgeClass: 'bg-success text-on-success bp-pill',
  },
  completed_late: {
    color: '#FACC15',
    textClass: 'text-primary',
    badgeClass: 'bg-primary text-on-primary bp-pill',
  },
};

function parseIsoDateParts(isoDate: string): {
  monthTitle: string;
  monthUpper: string;
  dayNum: number;
  dayPadded: string;
  year: number;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const dayNum = Number(match[3]);
  const monthTitle = SHORT_MONTHS[monthIdx];
  if (!monthTitle) return null;
  return {
    monthTitle,
    monthUpper: monthTitle.toUpperCase(),
    dayNum,
    dayPadded: String(dayNum).padStart(2, '0'),
    year,
  };
}

function formatTvaMonthDay(isoDate: string): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate.toUpperCase();
  return `${parts.monthUpper} ${parts.dayPadded}`;
}

function formatShortMonthDay(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  return `${parts.monthTitle} ${parts.dayNum}`;
}

function formatTooltipDayLabel(
  isoDate: string,
  isToday: boolean,
  isFinishedPoint = false,
): string {
  const parts = parseIsoDateParts(isoDate);
  const shortDate = parts ? `${parts.monthTitle} ${parts.dayNum}` : isoDate;
  if (isFinishedPoint) return `Finished · ${shortDate}`;
  return isToday ? `Today · ${shortDate}` : shortDate;
}

function formatPaceNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(1)));
}

function formatSignedPaceNumber(value: number): string {
  const formatted = formatPaceNumber(value);
  return value > 0 ? `+${formatted}` : formatted;
}

function getTvaBadgeLabel(paceFlow: PaceFlowResult): string {
  if (paceFlow.isCompleted) {
    return paceFlow.statusLabel;
  }
  if (!paceFlow.hasPlan) return 'NO STUDY PLAN';
  const unitShort = paceFlow.unit === 'minutes' ? 'm' : '';
  if (paceFlow.status === 'ahead') {
    return `${formatSignedPaceNumber(paceFlow.deviation)}${unitShort} AHEAD`;
  }
  if (paceFlow.status === 'behind') {
    return `${formatSignedPaceNumber(paceFlow.deviation)}${unitShort} BRANCHING`;
  }
  return 'ON TIMELINE';
}

function getTooltipVarianceLabel(deviation: number, unit: PaceFlowResult['unit']): {
  label: string;
  color: string;
} {
  const unitShort = unit === 'minutes' ? 'm' : '';
  if (deviation > 0) {
    return {
      label: `${formatSignedPaceNumber(deviation)}${unitShort} AHEAD`,
      color: '#F59E0B',
    };
  }
  if (deviation < 0) {
    return {
      label: `${formatSignedPaceNumber(deviation)}${unitShort} BRANCHING`,
      color: '#FCA5A5',
    };
  }
  return {
    label: '0 (ON TIMELINE)',
    color: '#FEF3C7',
  };
}

function buildSacredWavePath(xStart: number, xEnd: number, y: number): string {
  const w = Math.max(1, xEnd - xStart);
  const x1 = xStart + w * 0.38;
  const x2 = xStart + w * 0.83;
  return [
    `M ${xStart.toFixed(1)} ${y.toFixed(1)}`,
    `C ${(xStart + w * 0.13).toFixed(1)} ${(y - 1.2).toFixed(1)}, ${(xStart + w * 0.25).toFixed(1)} ${(y + 1.2).toFixed(1)}, ${x1.toFixed(1)} ${y.toFixed(1)}`,
    `C ${(x1 + w * 0.15).toFixed(1)} ${(y - 1.1).toFixed(1)}, ${(x1 + w * 0.3).toFixed(1)} ${(y + 1.1).toFixed(1)}, ${x2.toFixed(1)} ${y.toFixed(1)}`,
    `C ${(x2 + w * 0.06).toFixed(1)} ${(y - 0.5).toFixed(1)}, ${(x2 + w * 0.12).toFixed(1)} ${(y + 0.2).toFixed(1)}, ${xEnd.toFixed(1)} ${y.toFixed(1)}`,
  ].join(' ');
}

function classifyEdge(a: CurveVertex, b: CurveVertex): BranchKind {
  if (a.deviation === 0 && b.deviation === 0) return 'sacred';
  if (a.deviation > 0 || b.deviation > 0) return 'ahead';
  return 'behind';
}

function buildBranchRuns(mappedPoints: ReadonlyArray<MappedPoint>, baselineY: number): BranchRun[] {
  if (mappedPoints.length < 2) return [];

  // Insert zero-crossing vertices whenever consecutive days cross the Sacred Timeline.
  const expanded: CurveVertex[] = [];
  for (let i = 0; i < mappedPoints.length; i += 1) {
    const curr = mappedPoints[i];
    const currVertex: CurveVertex = {
      x: curr.x,
      y: curr.y,
      deviation: curr.point.deviation,
    };
    expanded.push(currVertex);

    if (i < mappedPoints.length - 1) {
      const next = mappedPoints[i + 1];
      const d1 = curr.point.deviation;
      const d2 = next.point.deviation;
      if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) {
        const t = Math.abs(d1) / (Math.abs(d1) + Math.abs(d2));
        expanded.push({
          x: curr.x + t * (next.x - curr.x),
          y: baselineY,
          deviation: 0,
        });
      }
    }
  }

  const runs: BranchRun[] = [];
  for (let i = 0; i < expanded.length - 1; i += 1) {
    const v0 = expanded[i];
    const v1 = expanded[i + 1];
    const kind = classifyEdge(v0, v1);
    const lastRun = runs[runs.length - 1];
    if (lastRun && lastRun.kind === kind) {
      lastRun.vertices.push(v1);
    } else {
      runs.push({ kind, vertices: [v0, v1] });
    }
  }

  return runs;
}

/**
 * Generates a smooth C1 monotonic cubic Bezier SVG path through branch vertices,
 * preserving zero slope at Sacred Timeline junctions and local peaks/valleys.
 */
function buildSmoothBranchPath(vertices: ReadonlyArray<CurveVertex>, kind: BranchKind): string {
  if (vertices.length === 0) return '';
  if (vertices.length === 1) {
    return `M ${vertices[0].x.toFixed(1)} ${vertices[0].y.toFixed(1)}`;
  }

  if (kind === 'sacred') {
    return vertices
      .map((v, idx) => `${idx === 0 ? 'M' : 'L'} ${v.x.toFixed(1)} ${v.y.toFixed(1)}`)
      .join(' ');
  }

  const n = vertices.length;
  const dx: number[] = new Array(n - 1);
  const secant: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i += 1) {
    const deltaX = vertices[i + 1].x - vertices[i].x;
    const deltaY = vertices[i + 1].y - vertices[i].y;
    dx[i] = deltaX;
    secant[i] = deltaX > 0.001 ? deltaY / deltaX : 0;
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = vertices[0].deviation === 0 ? 0 : secant[0];
  tangents[n - 1] = vertices[n - 1].deviation === 0 ? 0 : secant[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (vertices[i].deviation === 0 || secant[i - 1] * secant[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / secant[i - 1] + w2 / secant[i]);
    }
  }

  // Enforce Fritsch-Carlson monotonicity clamp so curves never overshoot extrema or redlines.
  for (let i = 0; i < n - 1; i += 1) {
    const s = secant[i];
    if (Math.abs(s) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / s;
      const b = tangents[i + 1] / s;
      const mag = Math.hypot(a, b);
      if (mag > 3) {
        const scale = 3 / mag;
        tangents[i] = scale * a * s;
        tangents[i + 1] = scale * b * s;
      }
    }
  }

  const commands: string[] = [`M ${vertices[0].x.toFixed(1)} ${vertices[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = vertices[i];
    const p1 = vertices[i + 1];
    const span = dx[i];
    if (span <= 0.001) {
      commands.push(`L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`);
      continue;
    }
    const third = span / 3;
    const cp1x = p0.x + third;
    const cp1y = p0.y + tangents[i] * third;
    const cp2x = p1.x - third;
    const cp2y = p1.y - tangents[i + 1] * third;
    commands.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
    );
  }

  return commands.join(' ');
}

export function PaceFlowChart({
  paceFlow,
  variant = 'overview',
  playlistTitle,
  headerControls,
}: PaceFlowChartProps) {
  const isCompact = variant === 'compact';
  const uid = useId().replace(/:/g, '');
  const monitorRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const [containerWidth, setContainerWidth] = useState<number>(isCompact ? 820 : 880);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    setHoveredIndex(null);
  }, [paceFlow]);

  useEffect(() => {
    const el = monitorRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setContainerWidth(w);
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }

    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const svgWidth = Math.max(280, containerWidth);
  const svgHeight = isCompact ? 128 : 176;
  const bandHeight = isCompact ? 18 : 22;
  const baselineY = svgHeight / 2;
  const maxOffset = isCompact ? 34 : 48;
  const padX = svgWidth < 480 ? 18 : 36;
  const xStart = padX;
  const xEnd = Math.max(xStart + 20, svgWidth - padX);
  const xSpan = xEnd - xStart;

  const statusMeta = STATUS_STYLE[paceFlow.status];
  const todayRatio = paceFlow.hasPlan
    ? Math.min(1, Math.max(0, paceFlow.idealLine.todayProgressRatio))
    : 0;
  const todayX = xStart + todayRatio * xSpan;

  const mappedPoints = useMemo<MappedPoint[]>(() => {
    if (!paceFlow.hasPlan) return [];
    const pts = paceFlow.points;
    const maxAbsDeviation = Math.max(
      1,
      Math.abs(paceFlow.deviation),
      ...pts.map((p) => Math.abs(p.deviation)),
    );

    if (pts.length === 0) {
      return [
        {
          x: todayX,
          y: baselineY,
          point: {
            date: paceFlow.idealLine.startDate,
            dayIndex: 0,
            progressRatio: todayRatio,
            ideal: paceFlow.idealToday,
            actual: paceFlow.actualToday,
            deviation: paceFlow.deviation,
          },
        },
      ];
    }

    return pts.map((p) => {
      const x = xStart + Math.min(1, Math.max(0, p.progressRatio)) * xSpan;
      const yOffset = (p.deviation / maxAbsDeviation) * maxOffset;
      const y = baselineY - yOffset;
      return { x, y, point: p };
    });
  }, [paceFlow, xStart, xSpan, todayX, todayRatio, baselineY, maxOffset]);

  const branchRuns = useMemo(
    () => buildBranchRuns(mappedPoints, baselineY),
    [mappedPoints, baselineY],
  );

  const sacredWavePath = useMemo(
    () => buildSacredWavePath(xStart, xEnd, baselineY),
    [xStart, xEnd, baselineY],
  );

  const lastMapped = mappedPoints[mappedPoints.length - 1] ?? null;
  const endX = lastMapped ? lastMapped.x : todayX;
  const endY = lastMapped ? lastMapped.y : baselineY;

  const activeHovered =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < mappedPoints.length
      ? mappedPoints[hoveredIndex]
      : null;

  const localTodayIso = getLocalDateYYYYMMDD();

  useLayoutEffect(() => {
    if (!activeHovered) {
      setTooltipPos(null);
      return;
    }
    const tooltipWidth = tooltipRef.current?.offsetWidth ?? 250;
    const left = Math.min(
      Math.max(activeHovered.x - tooltipWidth / 2, 8),
      Math.max(8, svgWidth - tooltipWidth - 8),
    );
    const showBelow = activeHovered.y < (isCompact ? 46 : 56);
    const top = showBelow
      ? Math.min(svgHeight - 34, activeHovered.y + 14)
      : Math.max(6, activeHovered.y - 38);
    setTooltipPos({ left, top });
  }, [activeHovered, svgWidth, svgHeight, isCompact]);

  function handleSvgMouseMove(e: MouseEvent<SVGSVGElement>) {
    if (mappedPoints.length === 0 || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pointerX = ((e.clientX - rect.left) / rect.width) * svgWidth;

    if (pointerX < xStart - 20 || pointerX > endX + 20) {
      setHoveredIndex(null);
      return;
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < mappedPoints.length; i += 1) {
      const dist = Math.abs(mappedPoints[i].x - pointerX);
      if (dist <= bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoveredIndex(bestIdx);
  }

  function handleSvgMouseLeave() {
    setHoveredIndex(null);
  }

  const sacredGlowId = `${uid}-sacred-glow`;
  const amberGlowId = `${uid}-amber-glow`;
  const crimsonGlowId = `${uid}-crimson-glow`;

  const tipGlowUrl =
    paceFlow.status === 'ahead'
      ? `url(#${amberGlowId})`
      : paceFlow.status === 'behind'
        ? `url(#${crimsonGlowId})`
        : `url(#${sacredGlowId})`;

  const todayLabelAnchor =
    todayX < xStart + 28 ? 'start' : todayX > xEnd - 28 ? 'end' : 'middle';
  const todayLabelX =
    todayLabelAnchor === 'start' ? xStart : todayLabelAnchor === 'end' ? xEnd : todayX;
  const todayLabelY =
    endY < baselineY - 6
      ? baselineY + (isCompact ? 23 : 27)
      : baselineY - (isCompact ? 17 : 20);

  const quarterTicks = [0.25, 0.5, 0.75]
    .map((ratio) => xStart + ratio * xSpan)
    .filter((tickX) => Math.abs(tickX - todayX) > 14);

  const badgeLabel = getTvaBadgeLabel(paceFlow);
  const badgeClass = paceFlow.hasPlan
    ? statusMeta.badgeClass
    : 'bg-surface-elevated border border-bp-border-soft text-on-surface-muted';

  const unitPlural = paceFlow.unit === 'minutes' ? 'MINS' : 'VIDEOS';
  const unitSingular = paceFlow.unit === 'minutes' ? 'MIN' : 'VIDEO';
  const varianceUnitWord = Math.abs(paceFlow.deviation) === 1 ? unitSingular : unitPlural;
  const varianceDaysDelta =
    paceFlow.idealLine.dailyTarget > 0
      ? paceFlow.deviation / paceFlow.idealLine.dailyTarget
      : null;
  const varianceDaysLabel =
    varianceDaysDelta !== null
      ? ` (${varianceDaysDelta > 0 ? '+' : ''}${varianceDaysDelta.toFixed(1)}d)`
      : '';

  const startMonthDay = formatTvaMonthDay(paceFlow.idealLine.startDate);
  const targetMonthDay = formatTvaMonthDay(paceFlow.idealLine.targetDate);
  const startShort = formatShortMonthDay(paceFlow.idealLine.startDate);
  const finishedShort = formatShortMonthDay(paceFlow.completionDate);
  const targetShort = formatShortMonthDay(paceFlow.idealLine.targetDate);
  const targetRightLabel =
    paceFlow.unit === 'minutes'
      ? `${targetMonthDay} · ${formatPaceNumber(paceFlow.idealLine.totalTarget)} MINS`
      : `${targetMonthDay} · ${formatPaceNumber(paceFlow.idealLine.totalTarget)} TOTAL`;

  const isSealedCompletion = paceFlow.isCompleted && paceFlow.hasPlan;
  const sealedPath = useMemo(() => {
    if (!isSealedCompletion || mappedPoints.length === 0) return '';
    if (mappedPoints.length === 1) {
      return `M ${xStart.toFixed(1)} ${baselineY.toFixed(1)} L ${mappedPoints[0].x.toFixed(1)} ${mappedPoints[0].y.toFixed(1)}`;
    }
    return buildSmoothBranchPath(
      mappedPoints.map((mp) => ({
        x: mp.x,
        y: mp.y,
        deviation: mp.point.deviation,
      })),
      'ahead',
    );
  }, [isSealedCompletion, mappedPoints, xStart, baselineY]);

  const minLateTargetX = Math.min(xStart + 36, (xStart + xEnd) / 2);
  const maxLateTargetX = Math.max(minLateTargetX, xEnd - 44);
  const lateTargetX = Math.min(
    Math.max(xStart + paceFlow.idealLine.targetProgressRatio * xSpan, minLateTargetX),
    maxLateTargetX,
  );
  const sealedLabelAnchor =
    endX > xEnd - 36 ? 'end' : endX < xStart + 28 ? 'start' : 'middle';
  const sealedLabelY =
    endY < baselineY - 6
      ? baselineY + (isCompact ? 18 : 22)
      : baselineY - (isCompact ? 14 : 17);

  const monitorViewport = (
    <div
      ref={monitorRef}
      className="relative w-full bg-surface border border-bp-border-soft rounded-md overflow-hidden"
    >
      {/* Interactive Hover Tooltip */}
      {activeHovered && tooltipPos ? (
        <div
          ref={tooltipRef}
          style={{ left: `${tooltipPos.left}px`, top: `${tooltipPos.top}px` }}
          className="pointer-events-none absolute z-20 px-2.5 py-1.5 rounded bg-surface border border-bp-border-soft text-on-surface font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shadow-[2px_2px_0px_#090B10]"
        >
          {(() => {
            const pt = activeHovered.point;
            const isFinishedPoint =
              paceFlow.isCompleted &&
              paceFlow.completionDate !== null &&
              pt.date === paceFlow.completionDate;
            const isTodayPoint =
              !isFinishedPoint &&
              (pt.date === localTodayIso ||
                (hoveredIndex === mappedPoints.length - 1 &&
                  pt.dayIndex === paceFlow.idealLine.elapsedDays &&
                  paceFlow.idealLine.elapsedDays > 0));
            const dayText = formatTooltipDayLabel(pt.date, isTodayPoint, isFinishedPoint);
            const unitShort = paceFlow.unit === 'minutes' ? 'm' : '';
            const varianceInfo = isFinishedPoint
              ? { label: 'SEALED', color: '#22C55E' }
              : getTooltipVarianceLabel(pt.deviation, paceFlow.unit);
            return (
              <>
                <span className="text-on-surface">{dayText}</span>
                {' · '}
                <span className="text-on-surface-muted">
                  IDEAL {formatPaceNumber(pt.ideal)}
                  {unitShort} / ACTUAL {formatPaceNumber(pt.actual)}
                  {unitShort}
                </span>
                {' · '}
                <span style={{ color: varianceInfo.color }}>{varianceInfo.label}</span>
              </>
            );
          })()}
        </div>
      ) : null}

      {!paceFlow.hasPlan ? (
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className={`w-full block ${isCompact ? 'h-32' : 'h-44'}`}
          role="img"
          aria-label="No active study plan Sacred Timeline baseline"
        >
          {/* Dimmed Threshold Bands */}
          <rect x={0} y={0} width={svgWidth} height={bandHeight} fill="#FACC15" fillOpacity={0.07} />
          <line
            x1={0}
            y1={bandHeight}
            x2={svgWidth}
            y2={bandHeight}
            stroke="#FACC15"
            strokeOpacity={0.28}
            strokeWidth={1}
          />
          <rect
            x={0}
            y={svgHeight - bandHeight}
            width={svgWidth}
            height={bandHeight}
            fill="#7F1D1D"
            fillOpacity={0.12}
          />
          <line
            x1={0}
            y1={svgHeight - bandHeight}
            x2={svgWidth}
            y2={svgHeight - bandHeight}
            stroke="#DC2626"
            strokeOpacity={0.28}
            strokeWidth={1}
          />

          {/* Baseline Bounds */}
          <line
            x1={xStart}
            y1={baselineY - 6}
            x2={xStart}
            y2={baselineY + 6}
            stroke="#3F3F46"
            strokeWidth={1.5}
          />
          <line
            x1={xEnd}
            y1={baselineY - 6}
            x2={xEnd}
            y2={baselineY + 6}
            stroke="#3F3F46"
            strokeWidth={1.5}
          />
          <line
            x1={xStart}
            y1={baselineY}
            x2={xEnd}
            y2={baselineY}
            stroke="#FEF3C7"
            strokeOpacity={0.25}
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
          <text
            x={svgWidth / 2}
            y={baselineY - 12}
            fill="#929093"
            fontSize={isCompact ? 10 : 11}
            fontFamily="Spline Sans Mono, monospace"
            textAnchor="middle"
            letterSpacing="0.5"
          >
            SET A STUDY PLAN TO TRACK IDEAL VS. ACTUAL PACE FLOW
          </text>
        </svg>
      ) : (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className={`w-full block ${isCompact ? 'h-32' : 'h-44'} select-none`}
          role="img"
          aria-label={`TVA Sacred Timeline pace monitor: ${paceFlow.statusLabel}. Ideal ${paceFlow.idealToday}, Actual ${paceFlow.actualToday}`}
          onMouseMove={handleSvgMouseMove}
          onMouseLeave={handleSvgMouseLeave}
        >
          <defs>
            <filter id={sacredGlowId} x="-10%" y="-80%" width="120%" height="260%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id={amberGlowId} x="-20%" y="-80%" width="140%" height="260%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id={crimsonGlowId} x="-40%" y="-100%" width="180%" height="300%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Top Yellowline Threshold Band */}
          <rect x={0} y={0} width={svgWidth} height={bandHeight} fill="#FACC15" fillOpacity={0.08} />
          <line
            x1={0}
            y1={bandHeight}
            x2={svgWidth}
            y2={bandHeight}
            stroke="#FACC15"
            strokeWidth={1.5}
          />
          <text
            x={16}
            y={isCompact ? 12 : 14}
            fill="#FCD34D"
            fontSize={isCompact ? 8 : 10}
            fontWeight="700"
            fontFamily="Spline Sans Mono, monospace"
            letterSpacing="0.8"
          >
            UPPER YELLOWLINE // +THRESHOLD
          </text>

          {/* Bottom Redline Threshold Band */}
          <rect
            x={0}
            y={svgHeight - bandHeight}
            width={svgWidth}
            height={bandHeight}
            fill="#7F1D1D"
            fillOpacity={0.28}
          />
          <line
            x1={0}
            y1={svgHeight - bandHeight}
            x2={svgWidth}
            y2={svgHeight - bandHeight}
            stroke="#EF4444"
            strokeWidth={1.5}
          />
          <text
            x={16}
            y={svgHeight - (isCompact ? 6 : 7)}
            fill="#FCA5A5"
            fontSize={isCompact ? 8 : 10}
            fontWeight="700"
            fontFamily="Spline Sans Mono, monospace"
            letterSpacing="0.8"
          >
            LOWER REDLINE // -THRESHOLD
          </text>

          {/* Subtle Vertical Grid Ticks */}
          <line
            x1={xStart}
            y1={bandHeight}
            x2={xStart}
            y2={svgHeight - bandHeight}
            stroke="#1E3A8A"
            strokeWidth={1}
          />
          {quarterTicks.map((tickX) => (
            <line
              key={tickX}
              x1={tickX}
              y1={bandHeight}
              x2={tickX}
              y2={svgHeight - bandHeight}
              stroke="#1E3A8A"
              strokeWidth={1}
              strokeDasharray="2 4"
            />
          ))}
          <line
            x1={todayX}
            y1={bandHeight}
            x2={todayX}
            y2={svgHeight - bandHeight}
            stroke="#FACC15"
            strokeOpacity={0.35}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          <line
            x1={xEnd}
            y1={bandHeight}
            x2={xEnd}
            y2={svgHeight - bandHeight}
            stroke="#3B82F6"
            strokeWidth={1}
          />

          {/* Ideal Baseline & Progress Path (Sealed Completion vs Live Sacred Timeline) */}
          {isSealedCompletion ? (
            <>
              {paceFlow.completionOutcome === 'early' ? (
                <>
                  <line
                    x1={xStart}
                    y1={baselineY}
                    x2={endX}
                    y2={baselineY}
                    stroke="#3F3F46"
                    strokeWidth={2}
                  />
                  <line
                    x1={endX}
                    y1={baselineY}
                    x2={xEnd}
                    y2={baselineY}
                    stroke="#3F3F46"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                  />
                  {!isCompact && paceFlow.daysDelta && xEnd - endX >= 48 ? (
                    <text
                      x={(endX + xEnd) / 2}
                      y={baselineY - 10}
                      fill="#929093"
                      fontSize={10}
                      fontFamily="Spline Sans Mono, monospace"
                      textAnchor="middle"
                    >
                      {paceFlow.daysDelta}d saved
                    </text>
                  ) : null}
                </>
              ) : paceFlow.completionOutcome === 'late' ? (
                <>
                  <line
                    x1={xStart}
                    y1={baselineY}
                    x2={lateTargetX}
                    y2={baselineY}
                    stroke="#3F3F46"
                    strokeWidth={2}
                  />
                  <line
                    x1={lateTargetX}
                    y1={baselineY}
                    x2={xEnd}
                    y2={baselineY}
                    stroke="#3F3F46"
                    strokeWidth={1.5}
                    strokeDasharray="2 4"
                  />
                  <line
                    x1={lateTargetX}
                    y1={baselineY - (isCompact ? 9 : 11)}
                    x2={lateTargetX}
                    y2={baselineY + (isCompact ? 9 : 11)}
                    stroke="#F59E0B"
                    strokeWidth={1.5}
                  />
                  <text
                    x={lateTargetX}
                    y={baselineY - (isCompact ? 13 : 16)}
                    fill="#F59E0B"
                    fontSize={isCompact ? 8 : 9}
                    fontFamily="Spline Sans Mono, monospace"
                    textAnchor="middle"
                    letterSpacing="0.8"
                  >
                    TARGET
                  </text>
                </>
              ) : (
                <line
                  x1={xStart}
                  y1={baselineY}
                  x2={xEnd}
                  y2={baselineY}
                  stroke="#3F3F46"
                  strokeWidth={2}
                />
              )}

              {/* Thin Vertical Dashed Connector from Sealed Node to Baseline */}
              {Math.abs(endY - baselineY) >= 4 ? (
                <line
                  x1={endX}
                  y1={baselineY}
                  x2={endX}
                  y2={endY}
                  stroke="#22C55E"
                  strokeWidth={1.25}
                  strokeDasharray="2 2"
                />
              ) : null}

              {/* Sealed Completion Label */}
              <line
                x1={endX}
                y1={baselineY - 6}
                x2={endX}
                y2={baselineY + 6}
                stroke="#22C55E"
                strokeWidth={1.5}
              />
              <text
                x={endX}
                y={sealedLabelY}
                fill="#22C55E"
                fontSize={isCompact ? 8 : 9}
                fontFamily="Spline Sans Mono, monospace"
                textAnchor={sealedLabelAnchor}
                letterSpacing="0.8"
              >
                SEALED
              </text>

              {/* Sealed Green Progress Branch */}
              {sealedPath ? (
                <path
                  d={sealedPath}
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth={isCompact ? 2 : 2.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {/* Hovered Day Indicator Reticle */}
              {activeHovered ? (
                <g pointerEvents="none">
                  <line
                    x1={activeHovered.x}
                    y1={bandHeight}
                    x2={activeHovered.x}
                    y2={svgHeight - bandHeight}
                    stroke="#22C55E"
                    strokeOpacity={0.35}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                  <circle
                    cx={activeHovered.x}
                    cy={activeHovered.y}
                    r={5}
                    fill="none"
                    stroke="#F3F0F2"
                    strokeWidth={1.25}
                  />
                  <circle cx={activeHovered.x} cy={activeHovered.y} r={2.2} fill="#22C55E" />
                </g>
              ) : null}

              {/* Solid Sealed Green Node */}
              <circle
                cx={endX}
                cy={endY}
                r={isCompact ? 4 : 5}
                fill="#22C55E"
                stroke="#121214"
                strokeWidth={2}
              />
            </>
          ) : (
            <>
              {/* Sacred Timeline (Ideal Pace Line across vertical center) */}
              <path
                d={sacredWavePath}
                fill="none"
                stroke="#93C5FD"
                strokeWidth={isCompact ? 1.75 : 2}
                strokeDasharray="5 5"
              />

              {/* Today Vertical Reticle along Sacred Timeline */}
              <g>
                <line
                  x1={todayX}
                  y1={baselineY - (isCompact ? 11 : 14)}
                  x2={todayX}
                  y2={baselineY + (isCompact ? 11 : 14)}
                  stroke="#F3F0F2"
                  strokeWidth={1.75}
                />
                <line
                  x1={todayX - 5}
                  y1={baselineY}
                  x2={todayX + 5}
                  y2={baselineY}
                  stroke="#F3F0F2"
                  strokeWidth={1.5}
                />
                <circle cx={todayX} cy={baselineY} r={2.5} fill="#F3F0F2" />
                <text
                  x={todayLabelX}
                  y={todayLabelY}
                  fill="#F3F0F2"
                  fontSize={isCompact ? 8 : 9}
                  fontWeight="700"
                  fontFamily="Spline Sans Mono, monospace"
                  textAnchor={todayLabelAnchor}
                  letterSpacing="0.8"
                >
                  TODAY
                </text>
              </g>

              {/* Diverging Branches (Actual Daily Progress up to Today) */}
              {branchRuns.map((run, idx) => {
                const d = buildSmoothBranchPath(run.vertices, run.kind);
                if (!d) return null;
                if (run.kind === 'sacred') {
                  return (
                    <path
                      key={`run-${idx}`}
                      d={d}
                      fill="none"
                      stroke="#93C5FD"
                      strokeWidth={isCompact ? 2 : 2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                }
                const isAhead = run.kind === 'ahead';
                return (
                  <path
                    key={`run-${idx}`}
                    d={d}
                    fill="none"
                    stroke={isAhead ? '#22C55E' : '#EF4444'}
                    strokeWidth={isCompact ? 2.5 : 3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}

              {/* Vertical Deviation Connector at Today */}
              {Math.abs(endY - baselineY) >= 4 ? (
                <line
                  x1={endX}
                  y1={baselineY + (endY > baselineY ? 3 : -3)}
                  x2={endX}
                  y2={endY + (endY > baselineY ? -5 : 5)}
                  stroke={statusMeta.color}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                  strokeOpacity={0.75}
                />
              ) : null}

              {/* Hovered Day Indicator Reticle */}
              {activeHovered ? (
                <g pointerEvents="none">
                  <line
                    x1={activeHovered.x}
                    y1={bandHeight}
                    x2={activeHovered.x}
                    y2={svgHeight - bandHeight}
                    stroke="#F59E0B"
                    strokeOpacity={0.35}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                  <circle
                    cx={activeHovered.x}
                    cy={activeHovered.y}
                    r={5}
                    fill="none"
                    stroke="#FEF3C7"
                    strokeWidth={1.25}
                    strokeOpacity={0.9}
                  />
                  <circle
                    cx={activeHovered.x}
                    cy={activeHovered.y}
                    r={2.2}
                    fill={
                      activeHovered.point.deviation > 0
                        ? '#F59E0B'
                        : activeHovered.point.deviation < 0
                          ? '#EF4444'
                          : '#FEF3C7'
                    }
                  />
                </g>
              ) : null}

              {/* Active Branch Tip (Today's current point with glow) */}
              <circle
                cx={endX}
                cy={endY}
                r={isCompact ? 3.5 : 4.5}
                fill={statusMeta.color}
                filter={tipGlowUrl}
                className={isCompact ? 'tip-pulse-compact' : 'tip-pulse'}
              />
              <circle cx={endX} cy={endY} r={isCompact ? 1.8 : 2.2} fill="#FEF3C7" />
            </>
          )}

          {/* Keyboard-accessible Hit Targets for Day Points */}
          {mappedPoints.length <= 120
            ? mappedPoints.map((mp, idx) => (
                <circle
                  key={`${mp.point.date}-${idx}`}
                  cx={mp.x}
                  cy={mp.y}
                  r={7}
                  fill="transparent"
                  className="cursor-pointer focus:outline-none"
                  tabIndex={0}
                  aria-label={`${mp.point.date}: Ideal ${formatPaceNumber(mp.point.ideal)}, Actual ${formatPaceNumber(mp.point.actual)}`}
                  onMouseEnter={() => setHoveredIndex(idx)}
                  onFocus={() => setHoveredIndex(idx)}
                  onBlur={() => setHoveredIndex((curr) => (curr === idx ? null : curr))}
                />
              ))
            : null}
        </svg>
      )}
    </div>
  );

  const legendAndBadge = (
    <div className="flex flex-wrap items-center gap-gutter-md">
      {isSealedCompletion ? (
        <>
          <span className="inline-flex items-center gap-gutter-xs font-mono text-mono-sm text-on-surface-muted">
            <span className="inline-block w-3 h-0.5 bg-brutal-ink" /> BASELINE
          </span>
          <span className="inline-flex items-center gap-gutter-xs font-mono text-mono-sm text-success font-semibold">
            <span className="inline-block w-3 h-0.5 bg-success" /> SEALED
          </span>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-gutter-xs font-mono text-mono-sm text-on-surface font-semibold">
            <span className="inline-block w-3 h-0.5 bg-brutal-ink" /> IDEAL
          </span>
          <span className="inline-flex items-center gap-gutter-xs font-mono text-mono-sm text-success font-semibold">
            <span className="inline-block w-3 h-0.5 bg-success" /> AHEAD
          </span>
          <span className="inline-flex items-center gap-gutter-xs font-mono text-mono-sm text-red-400 font-semibold">
            <span className="inline-block w-3 h-0.5 bg-red-600" /> BEHIND
          </span>
        </>
      )}
      <span
        title={paceFlow.statusLabel}
        className={`font-mono text-mono-sm px-gutter-md py-gutter-xs rounded tabular-nums ${badgeClass}`}
      >
        {badgeLabel}
      </span>
    </div>
  );

  const completionDaysLabel =
    paceFlow.totalDaysTaken === 1 ? '1 day' : `${paceFlow.totalDaysTaken ?? 1} days`;
  const completionFooter = (
    <div
      className={`flex flex-wrap items-center justify-between gap-gutter-sm bg-surface-elevated border border-bp-border-soft rounded-md font-mono tabular-nums ${
        isCompact ? 'px-gutter-md py-gutter-xs text-[11px]' : 'px-gutter-lg py-gutter-sm text-mono-sm'
      }`}
    >
      <span className="text-on-surface-muted">Start · {startShort}</span>
      <span className="text-success font-semibold">
        Finished · {finishedShort} ({paceFlow.totalVideos} / {paceFlow.totalVideos} ·{' '}
        {completionDaysLabel})
      </span>
      <span
        className={
          paceFlow.completionOutcome === 'late' ? 'text-primary font-semibold' : 'text-on-surface-muted'
        }
      >
        Target · {targetShort}
      </span>
    </div>
  );

  if (isCompact) {
    return (
      <div className="w-full flex flex-col gap-gutter-xs">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <span className="font-mono text-label-sm font-bold uppercase tracking-wider text-on-surface">
            PACE FLOW · SACRED TIMELINE
          </span>
          <div className="flex flex-wrap items-center gap-gutter-sm text-[11px]">
            {isSealedCompletion ? (
              <>
                <span className="inline-flex items-center gap-gutter-xs font-mono text-on-surface-muted">
                  <span className="inline-block w-2.5 h-0.5 bg-brutal-ink" /> BASELINE
                </span>
                <span className="inline-flex items-center gap-gutter-xs font-mono text-success font-semibold">
                  <span className="inline-block w-2.5 h-0.5 bg-success" /> SEALED
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-gutter-xs font-mono text-on-surface font-semibold">
                  <span className="inline-block w-2.5 h-0.5 bg-brutal-ink" /> IDEAL
                </span>
                <span className="inline-flex items-center gap-gutter-xs font-mono text-success font-semibold">
                  <span className="inline-block w-2.5 h-0.5 bg-success" /> AHEAD
                </span>
                <span className="inline-flex items-center gap-gutter-xs font-mono text-red-400 font-semibold">
                  <span className="inline-block w-2.5 h-0.5 bg-red-600" /> BEHIND
                </span>
              </>
            )}
            <span
              title={paceFlow.statusLabel}
              className={`font-mono text-[11px] px-gutter-sm py-0.5 rounded tabular-nums ${badgeClass}`}
            >
              {badgeLabel}
            </span>
          </div>
        </div>

        {monitorViewport}

        {paceFlow.hasPlan ? (
          isSealedCompletion ? (
            completionFooter
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm bg-surface-elevated border border-bp-border-soft rounded-md px-gutter-md py-gutter-xs font-mono tabular-nums">
              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">START</span>
                <span className="text-[11px] text-on-surface font-semibold">{startMonthDay} · DAY 01</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">
                  TODAY (IDEAL vs ACTUAL)
                </span>
                <span className="text-[11px] text-on-surface font-semibold">
                  {formatPaceNumber(paceFlow.idealToday)}{' '}
                  <span className="text-on-surface-muted">vs</span>{' '}
                  {formatPaceNumber(paceFlow.actualToday)}{' '}
                  <span className="text-on-surface-muted">{unitPlural}</span>
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">VARIANCE</span>
                <span className={`text-[11px] font-semibold ${statusMeta.textClass}`}>
                  {formatSignedPaceNumber(paceFlow.deviation)} {varianceUnitWord}
                  {varianceDaysLabel}
                </span>
              </div>
              <div className="flex flex-col sm:items-end">
                <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">TARGET</span>
                <span className="text-[11px] text-on-surface font-semibold">{targetRightLabel}</span>
              </div>
            </div>
          )
        ) : null}
      </div>
    );
  }

  return (
    <section
      aria-label="Pace and Schedule Flow"
      className="bp-card rounded-md p-gutter-xl flex flex-col gap-gutter-md"
    >
      {/* Card Header */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-md border-b border-bp-border-soft">
        <div className="flex flex-wrap items-center gap-gutter-md min-w-0">
          <h2 className="font-headline text-title-md font-bold uppercase text-on-surface">
            PACE FLOW —
          </h2>
          {headerControls ??
            (playlistTitle ? (
              <span className="font-mono text-mono-sm font-semibold px-gutter-md py-gutter-xs bg-surface-elevated border border-bp-border-soft rounded-md text-on-surface truncate max-w-full sm:max-w-xs">
                {playlistTitle}
              </span>
            ) : null)}
        </div>
        {legendAndBadge}
      </header>

      {/* Monitor Viewport */}
      {monitorViewport}

      {/* Telemetry Footer */}
      {paceFlow.hasPlan ? (
        isSealedCompletion ? (
          completionFooter
        ) : (
          <footer className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-gutter-md bg-surface-elevated border border-bp-border-soft rounded-md px-gutter-lg py-gutter-sm font-mono tabular-nums">
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">START</span>
              <span className="text-mono-sm text-on-surface font-semibold">{startMonthDay} · DAY 01</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">
                TODAY (IDEAL vs ACTUAL)
              </span>
              <span className="text-mono-sm text-on-surface font-semibold">
                {formatPaceNumber(paceFlow.idealToday)}{' '}
                <span className="text-on-surface-muted">vs</span>{' '}
                {formatPaceNumber(paceFlow.actualToday)}{' '}
                <span className="text-on-surface-muted">{unitPlural}</span>
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">VARIANCE</span>
              <span className={`text-mono-sm font-semibold ${statusMeta.textClass}`}>
                {formatSignedPaceNumber(paceFlow.deviation)} {varianceUnitWord}
                {varianceDaysLabel}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">TARGET</span>
              <span className="text-mono-sm text-on-surface font-semibold">{targetRightLabel}</span>
            </div>
            <div className="flex flex-col lg:items-end col-span-2 sm:col-span-1">
              <span className="text-[10px] uppercase tracking-wider text-on-surface-muted font-semibold">STATUS</span>
              <span className={`text-mono-sm font-semibold ${statusMeta.textClass}`}>
                {paceFlow.statusLabel.toUpperCase()}
              </span>
            </div>
          </footer>
        )
      ) : null}
    </section>
  );
}
