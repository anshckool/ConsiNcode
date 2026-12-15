import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import {
  calculateGroupPaceFlow,
  type GroupMemberFlowSeries,
  type GroupPaceSeriesPoint,
} from '../lib/groupPaceFlow';
import { getLocalDateYYYYMMDD } from '../services/trackerService';
import type { GroupPaceFilterMode, GroupPaceFlowPayload } from '../types/social';

export interface GroupPaceFlowChartProps {
  payload: GroupPaceFlowPayload | null;
  isLoading?: boolean;
  activeMemberKey: string | null;
  onHoverMember: (memberKey: string | null) => void;
  onSaveGroupGoal?: (startDate: string | null, endDate: string | null) => Promise<void>;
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

interface SvgVertex {
  x: number;
  y: number;
  point: GroupPaceSeriesPoint;
}

function parseIsoParts(isoDate: string): {
  monthTitle: string;
  monthUpper: string;
  dayNum: number;
  dayPadded: string;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const monthIdx = Number(match[2]) - 1;
  const dayNum = Number(match[3]);
  const monthTitle = SHORT_MONTHS[monthIdx];
  if (!monthTitle) return null;
  return {
    monthTitle,
    monthUpper: monthTitle.toUpperCase(),
    dayNum,
    dayPadded: String(dayNum).padStart(2, '0'),
  };
}

export function formatShortMonthDay(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const parts = parseIsoParts(isoDate);
  if (!parts) return isoDate;
  return `${parts.monthTitle} ${parts.dayNum}`;
}

function formatUpperMonthDay(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const parts = parseIsoParts(isoDate);
  if (!parts) return isoDate.toUpperCase();
  return `${parts.monthUpper} ${parts.dayPadded}`;
}

function addDaysToIso(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  const baseMs = match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : Date.now();
  const next = new Date(baseMs + days * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildMonotonicSvgPath(vertices: ReadonlyArray<SvgVertex>): string {
  if (vertices.length === 0) return '';
  if (vertices.length === 1) {
    const v = vertices[0];
    return `M ${v.x.toFixed(1)} ${v.y.toFixed(1)}`;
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
  tangents[0] = secant[0];
  tangents[n - 1] = secant[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (secant[i - 1] * secant[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / secant[i - 1] + w2 / secant[i]);
    }
  }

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

function formatSignedDeltaPct(deviationPct: number): string {
  const rounded = Math.round(deviationPct);
  if (rounded > 0) return `+${rounded}%`;
  return `${rounded}%`;
}

function getShortMemberLabel(member: GroupMemberFlowSeries): string {
  if (member.isCurrentUser) return 'You';
  if (member.isAnonymous) return member.displayName;
  const firstWord = member.displayName.trim().split(/\s+/)[0];
  return firstWord || member.displayName;
}

export function GroupPaceFlowChart({
  payload,
  isLoading = false,
  activeMemberKey,
  onHoverMember,
  onSaveGroupGoal,
}: GroupPaceFlowChartProps) {
  const [filterMode, setFilterMode] = useState<GroupPaceFilterMode>('top5');
  const [isolatedMemberKey, setIsolatedMemberKey] = useState<string | null>(null);
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(880);

  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [goalStartInput, setGoalStartInput] = useState('');
  const [goalEndInput, setGoalEndInput] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);
  const [isSavingGoal, setIsSavingGoal] = useState(false);

  const monitorRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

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

  useEffect(() => {
    setHoveredDayIndex(null);
  }, [payload, filterMode]);

  const flow = useMemo(() => {
    if (!payload) return null;
    return calculateGroupPaceFlow(payload, filterMode);
  }, [payload, filterMode]);

  const svgWidth = Math.max(300, containerWidth);
  const svgHeight = 212;
  const baselineY = 114;
  const maxOffset = 62;
  const padX = svgWidth < 480 ? 20 : 38;
  const xStart = padX;
  const xEnd = Math.max(xStart + 40, svgWidth - padX);
  const xSpan = xEnd - xStart;

  const memberPaths = useMemo(() => {
    if (!flow) return [];

    // Draw ghosts first, then contenders, then You on top so highlighted yellow always sits above.
    const ordered = [...flow.visibleMembers].sort((a, b) => {
      const weight = (m: GroupMemberFlowSeries) =>
        m.isCurrentUser ? 3 : m.visibility === 'highlighted' ? 2 : 1;
      const diff = weight(a) - weight(b);
      if (diff !== 0) return diff;
      return b.rank - a.rank;
    });

    const maxAbs = Math.max(25, flow.maxAbsDeviationPct);

    return ordered.map((member) => {
      const vertices: SvgVertex[] = member.points.map((pt) => {
        const x = xStart + Math.min(1, Math.max(0, pt.progressRatio)) * xSpan;
        const yOffset = (pt.deviationPct / maxAbs) * maxOffset;
        const y = Math.min(baselineY + maxOffset, Math.max(baselineY - maxOffset, baselineY - yOffset));
        return { x, y, point: pt };
      });

      const lastVertex = vertices[vertices.length - 1] ?? {
        x: xStart + flow.todayProgressRatio * xSpan,
        y: baselineY,
        point: {
          date: flow.todayDate,
          dayIndex: 0,
          progressRatio: flow.todayProgressRatio,
          idealPct: flow.idealTodayPct,
          actualPct: member.currentWatchTimePct,
          deviationPct: member.latestDeviationPct,
        },
      };

      return {
        member,
        vertices,
        pathD: buildMonotonicSvgPath(vertices),
        endX: lastVertex.x,
        endY: lastVertex.y,
      };
    });
  }, [flow, xStart, xSpan, baselineY]);

  const spotlightKey = activeMemberKey ?? isolatedMemberKey;

  const todayX = flow ? xStart + Math.min(1, Math.max(0, flow.todayProgressRatio)) * xSpan : xStart;
  const targetX = flow ? xStart + Math.min(1, Math.max(0, flow.targetProgressRatio)) * xSpan : xEnd;

  const activeDayIdx = useMemo(() => {
    if (!flow || flow.timelineDays.length === 0) return null;
    if (hoveredDayIndex !== null && hoveredDayIndex >= 0 && hoveredDayIndex < flow.timelineDays.length) {
      return hoveredDayIndex;
    }
    return null;
  }, [flow, hoveredDayIndex]);

  const activeDay =
    flow && activeDayIdx !== null ? flow.timelineDays[activeDayIdx] : null;
  const hoverX = activeDay
    ? xStart + Math.min(1, Math.max(0, activeDay.progressRatio)) * xSpan
    : null;

  const tooltipEntries = useMemo(() => {
    if (!flow || !activeDay) return [];
    const targetDate = activeDay.date;
    const pool = spotlightKey
      ? flow.visibleMembers.filter((m) => m.memberKey === spotlightKey)
      : flow.legendMembers;

    const entries = pool.map((m) => {
      const pointOnDay = m.points.find((p) => p.date === targetDate);
      const lastPoint = m.points[m.points.length - 1];
      const useFrozen = m.isCompleted && (!pointOnDay || targetDate > (m.completionDate ?? ''));
      const actualPct = useFrozen ? 100 : (pointOnDay?.actualPct ?? lastPoint?.actualPct ?? 0);
      const deviationPct = useFrozen
        ? Math.round((100 - activeDay.idealPct) * 10) / 10
        : (pointOnDay?.deviationPct ?? lastPoint?.deviationPct ?? 0);

      return {
        memberKey: m.memberKey,
        label: getShortMemberLabel(m),
        isCurrentUser: m.isCurrentUser,
        isCompleted: m.isCompleted && (!m.completionDate || targetDate >= m.completionDate),
        color: m.isCompleted ? '#22C55E' : m.color,
        actualPct,
        deviationPct,
      };
    });

    entries.sort((a, b) => {
      if (b.actualPct !== a.actualPct) return b.actualPct - a.actualPct;
      if (a.isCurrentUser && !b.isCurrentUser) return -1;
      if (!a.isCurrentUser && b.isCurrentUser) return 1;
      return 0;
    });

    if (entries.length <= 6) return entries;
    const top = entries.slice(0, 5);
    if (!top.some((e) => e.isCurrentUser)) {
      const youEntry = entries.find((e) => e.isCurrentUser);
      if (youEntry) top.push(youEntry);
    }
    return top;
  }, [flow, activeDay, spotlightKey]);

  function scrubToClientX(clientX: number) {
    if (!flow || flow.timelineDays.length === 0 || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pointerX = ((clientX - rect.left) / rect.width) * svgWidth;

    if (pointerX < xStart - 20 || pointerX > Math.max(todayX, xStart) + 20) {
      setHoveredDayIndex(null);
      return;
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < flow.timelineDays.length; i += 1) {
      const dayX = xStart + Math.min(1, Math.max(0, flow.timelineDays[i].progressRatio)) * xSpan;
      const dist = Math.abs(dayX - pointerX);
      if (dist <= bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoveredDayIndex(bestIdx);
  }

  function handleSvgMouseMove(e: MouseEvent<SVGSVGElement>) {
    scrubToClientX(e.clientX);
  }

  function handleSvgTouchMove(e: TouchEvent<SVGSVGElement>) {
    if (e.touches.length > 0) {
      scrubToClientX(e.touches[0].clientX);
    }
  }

  function openGoalModal() {
    if (!payload) return;
    const todayIso = getLocalDateYYYYMMDD();
    const createdIso = payload.created_at ? payload.created_at.slice(0, 10) : todayIso;
    setGoalStartInput(payload.target_start_date ?? createdIso);
    setGoalEndInput(payload.target_end_date ?? addDaysToIso(payload.target_start_date ?? todayIso, 30));
    setGoalError(null);
    setIsGoalModalOpen(true);
  }

  function applyGoalPreset(days: number) {
    const start = goalStartInput || getLocalDateYYYYMMDD();
    setGoalStartInput(start);
    setGoalEndInput(addDaysToIso(start, days));
    setGoalError(null);
  }

  async function handleSubmitGoal(e: FormEvent) {
    e.preventDefault();
    if (!onSaveGroupGoal) return;
    if (!goalStartInput || !goalEndInput) {
      setGoalError('Please pick both a start date and a target end date.');
      return;
    }
    if (goalEndInput < goalStartInput) {
      setGoalError('Target end date must be on or after the start date.');
      return;
    }
    setIsSavingGoal(true);
    setGoalError(null);
    try {
      await onSaveGroupGoal(goalStartInput, goalEndInput);
      setIsGoalModalOpen(false);
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : 'Failed to update group goal.');
    } finally {
      setIsSavingGoal(false);
    }
  }

  async function handleClearGoal() {
    if (!onSaveGroupGoal) return;
    setIsSavingGoal(true);
    setGoalError(null);
    try {
      await onSaveGroupGoal(null, null);
      setIsGoalModalOpen(false);
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : 'Failed to clear group goal.');
    } finally {
      setIsSavingGoal(false);
    }
  }

  if (!payload || !flow) {
    return (
      <section
        aria-label="Group Pace Flow"
        className="bg-[#121214] border border-[#242428] rounded-lg p-gutter-xl flex items-center justify-between gap-gutter-md"
      >
        <div className="flex items-center gap-gutter-md">
          <span className="w-2.5 h-2.5 rounded-full bg-[#FACC15] shrink-0" aria-hidden="true" />
          <span className="font-body text-body-sm text-[#929093]">
            {isLoading
              ? 'Loading Group Pace Flow timeline...'
              : 'Group Pace Flow timeline is unavailable until migration 005_group_pace_flow.sql is applied.'}
          </span>
        </div>
      </section>
    );
  }

  const hasGroupTarget = flow.baselineMode === 'group_target';
  const baselineBadgeText = hasGroupTarget
    ? `Baseline: Group Target (${formatShortMonthDay(flow.targetDate)})`
    : 'Baseline: Group Average';

  const todayReticleAnchor =
    todayX < xStart + 44 ? 'start' : todayX > xEnd - 44 ? 'end' : 'middle';
  const todayLabelText = `${hasGroupTarget ? 'TODAY · IDEAL' : 'TODAY · AVG'}: ${Math.round(flow.idealTodayPct)}%`;

  const filterTabs: { id: GroupPaceFilterMode; label: string }[] = [
    { id: 'top5', label: 'Top 5 + You' },
    { id: 'all', label: 'All Members' },
    { id: 'vs_leader', label: 'You vs #1' },
  ];

  return (
    <section
      aria-label="Group Pace Flow"
      className="bg-[#121214] border border-[#242428] rounded-lg overflow-hidden"
    >
      {/* Header */}
      <header className="px-gutter-xl py-gutter-lg border-b border-[#242428] flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-md">
          <h3 className="font-label text-label-sm uppercase tracking-wider text-[#F3F0F2]">
            GROUP PACE FLOW
          </h3>
          <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-[#1A1A1E] border border-[#242428] rounded-md text-[#929093] tabular-nums">
            {baselineBadgeText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div
            role="tablist"
            aria-label="Member filter"
            className="inline-flex items-center bg-[#1A1A1E] border border-[#242428] rounded-md p-0.5 gap-0.5"
          >
            {filterTabs.map((tab) => {
              const selected = filterMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setFilterMode(tab.id);
                    setIsolatedMemberKey(null);
                  }}
                  className={`px-gutter-md py-gutter-xs rounded font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                    selected
                      ? 'bg-[#231B00] border border-[#FACC15] text-[#FACC15]'
                      : 'border border-transparent text-[#929093] hover:text-[#F3F0F2]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {payload.is_creator && onSaveGroupGoal ? (
            <button
              type="button"
              onClick={openGoalModal}
              className="px-gutter-md py-gutter-xs bg-[#1A1A1E] border border-[#242428] rounded-md font-label text-label-md text-[#929093] hover:text-[#F3F0F2] hover:border-[#303032] transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
            >
              {hasGroupTarget ? 'Edit Goal' : 'Set Group Goal'}
            </button>
          ) : null}
        </div>
      </header>

      {/* Inline Edit Group Goal Drawer / Modal */}
      {isGoalModalOpen ? (
        <form
          onSubmit={(e) => void handleSubmitGoal(e)}
          className="px-gutter-xl py-gutter-lg bg-[#1A1A1E] border-b border-[#242428] flex flex-col gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-[#F3F0F2]">
              Set Shared Group Target Timeline
            </span>
            <div className="flex items-center gap-gutter-xs">
              <button
                type="button"
                onClick={() => applyGoalPreset(30)}
                className="px-gutter-sm py-gutter-xs bg-[#121214] border border-[#242428] rounded font-mono text-[11px] text-[#929093] hover:text-[#F3F0F2] hover:border-[#FACC15]"
              >
                30 Days
              </button>
              <button
                type="button"
                onClick={() => applyGoalPreset(60)}
                className="px-gutter-sm py-gutter-xs bg-[#121214] border border-[#242428] rounded font-mono text-[11px] text-[#929093] hover:text-[#F3F0F2] hover:border-[#FACC15]"
              >
                60 Days
              </button>
              {hasGroupTarget ? (
                <button
                  type="button"
                  disabled={isSavingGoal}
                  onClick={() => void handleClearGoal()}
                  className="px-gutter-sm py-gutter-xs bg-[#121214] border border-[#242428] rounded font-mono text-[11px] text-[#F87171] hover:border-[#DE3730] disabled:opacity-50"
                >
                  Clear Goal
                </button>
              ) : null}
            </div>
          </div>

          {goalError ? (
            <p role="alert" className="font-body text-body-sm text-[#F87171]">
              {goalError}
            </p>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-end">
            <div className="flex flex-col gap-gutter-xs">
              <label
                htmlFor="group-goal-start-date"
                className="font-label text-label-sm uppercase tracking-wider text-[#929093]"
              >
                Target Start Date
              </label>
              <input
                id="group-goal-start-date"
                type="date"
                value={goalStartInput}
                onChange={(e) => setGoalStartInput(e.target.value)}
                className="w-full px-gutter-md py-gutter-sm bg-[#121214] border border-[#242428] rounded-md font-mono text-mono-sm text-[#F3F0F2] focus:outline-none focus:border-[#FACC15]"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label
                htmlFor="group-goal-end-date"
                className="font-label text-label-sm uppercase tracking-wider text-[#929093]"
              >
                Target End Date
              </label>
              <input
                id="group-goal-end-date"
                type="date"
                value={goalEndInput}
                onChange={(e) => setGoalEndInput(e.target.value)}
                className="w-full px-gutter-md py-gutter-sm bg-[#121214] border border-[#242428] rounded-md font-mono text-mono-sm text-[#F3F0F2] focus:outline-none focus:border-[#FACC15]"
              />
            </div>

            <div className="flex items-center justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => setIsGoalModalOpen(false)}
                className="px-gutter-md py-gutter-sm bg-[#121214] border border-[#242428] rounded-md font-label text-label-md text-[#929093] hover:text-[#F3F0F2]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingGoal}
                className="px-gutter-lg py-gutter-sm bg-[#FACC15] text-[#0B0B0C] rounded-md font-label text-label-md font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {isSavingGoal ? 'Saving...' : 'Save Goal'}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {/* Flat Matte SVG Timeline Viewport */}
      <div className="px-gutter-xl pt-gutter-lg pb-gutter-md flex flex-col gap-gutter-sm">
        <div
          ref={monitorRef}
          className="relative w-full bg-[#0B0B0C] border border-[#242428] rounded-md overflow-hidden"
        >
          {/* Interactive Scrubbing Tooltip Overlay (zero layout shift) */}
          {activeDay ? (
            <div className="pointer-events-none absolute top-2 inset-x-2 z-20 flex justify-center">
              <div className="bg-[#0B0B0C] border border-[#242428] rounded-md px-gutter-md py-1 font-mono text-[11px] sm:text-mono-sm text-[#F3F0F2] tabular-nums flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 max-w-full">
                <span className="text-[#F3F0F2]">
                  {formatShortMonthDay(activeDay.date)} ·{' '}
                  {hasGroupTarget ? 'Ideal' : 'Avg'} {Math.round(activeDay.idealPct)}%
                </span>
                {tooltipEntries.map((entry) => (
                  <span key={entry.memberKey} className="inline-flex items-center gap-1.5">
                    <span className="text-[#929093]">|</span>
                    <span style={{ color: entry.color }}>
                      {entry.label} {Math.round(entry.actualPct)}%{' '}
                      {entry.isCompleted ? '(Done)' : `(${formatSignedDeltaPct(entry.deviationPct)})`}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-52 sm:h-56 block select-none touch-none"
            role="img"
            aria-label="Group Pace Flow multi-member progress timeline"
            onMouseMove={handleSvgMouseMove}
            onMouseLeave={() => setHoveredDayIndex(null)}
            onTouchStart={handleSvgTouchMove}
            onTouchMove={handleSvgTouchMove}
          >
            {/* Vertical endpoint and milestone ticks (no gridlines) */}
            <line x1={xStart} y1={16} x2={xStart} y2={svgHeight - 16} stroke="#242428" strokeWidth={1} />
            {hasGroupTarget && Math.abs(targetX - todayX) > 6 ? (
              <line
                x1={targetX}
                y1={16}
                x2={targetX}
                y2={svgHeight - 16}
                stroke="#242428"
                strokeWidth={1}
              />
            ) : null}
            <line
              x1={todayX}
              y1={16}
              x2={todayX}
              y2={svgHeight - 16}
              stroke="#FACC15"
              strokeOpacity={0.35}
              strokeWidth={1}
              strokeDasharray="3 3"
            />

            {/* Direction labels */}
            <text
              x={xStart + 8}
              y={38}
              fill="#929093"
              fontFamily="Spline Sans Mono, monospace"
              fontSize={9}
            >
              AHEAD ↑
            </text>
            <text
              x={xStart + 8}
              y={svgHeight - 16}
              fill="#929093"
              fontFamily="Spline Sans Mono, monospace"
              fontSize={9}
            >
              BEHIND ↓
            </text>

            {/* Dead-center horizontal 2px baseline (#3F3F46) */}
            <line
              x1={xStart}
              y1={baselineY}
              x2={xEnd}
              y2={baselineY}
              stroke="#3F3F46"
              strokeWidth={2}
            />

            {/* Today Reticle along center baseline */}
            <line
              x1={todayX}
              y1={baselineY - 8}
              x2={todayX}
              y2={baselineY + 8}
              stroke="#F3F0F2"
              strokeWidth={1.25}
              strokeOpacity={0.7}
            />
            <circle cx={todayX} cy={baselineY} r={2.5} fill="#F3F0F2" />
            <text
              x={todayX}
              y={baselineY + 20}
              fill="#929093"
              fontSize={9}
              fontFamily="Spline Sans Mono, monospace"
              textAnchor={todayReticleAnchor}
              letterSpacing="0.5"
            >
              {todayLabelText}
            </text>

            {/* Hover scrub hairline */}
            {hoverX !== null ? (
              <line
                x1={hoverX}
                y1={12}
                x2={hoverX}
                y2={svgHeight - 12}
                stroke="#929093"
                strokeOpacity={0.5}
                strokeWidth={1}
                strokeDasharray="2 2"
              />
            ) : null}

            {/* Member branches */}
            {memberPaths.map(({ member, pathD, endX, endY }) => {
              const isSpotlightTarget = spotlightKey === member.memberKey;
              const isDimmed = spotlightKey !== null && !isSpotlightTarget;

              const strokeOpacity = isSpotlightTarget
                ? 1
                : isDimmed
                  ? 0.2
                  : member.baseOpacity;

              const computedStrokeWidth = isSpotlightTarget
                ? 2.5
                : member.strokeWidth;

              const connectorEndY =
                Math.abs(endY - baselineY) > 2 ? endY : baselineY;

              return (
                <g
                  key={member.memberKey}
                  data-member-key={member.memberKey}
                  style={{ opacity: strokeOpacity }}
                >
                  {/* Vertical dashed connector down/up to center baseline for You (or spotlighted member) */}
                  {(member.isCurrentUser || isSpotlightTarget) && Math.abs(connectorEndY - baselineY) > 3 ? (
                    <line
                      x1={endX}
                      y1={connectorEndY}
                      x2={endX}
                      y2={baselineY}
                      stroke={member.color}
                      strokeWidth={1.25}
                      strokeDasharray="3 3"
                      strokeOpacity={0.75}
                    />
                  ) : null}

                  {pathD ? (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={member.color}
                      strokeWidth={computedStrokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}

                  <circle
                    cx={endX}
                    cy={endY}
                    r={member.isCompleted ? 4.5 : member.isCurrentUser || isSpotlightTarget ? 4.5 : 3.5}
                    fill={member.endNodeColor}
                    stroke="#0B0B0C"
                    strokeWidth={1.5}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Compact Axis Telemetry Footer */}
        <div className="grid grid-cols-3 items-center bg-[#0B0B0C] border border-[#242428] rounded-md px-gutter-lg py-gutter-sm font-mono text-mono-sm tabular-nums gap-gutter-sm">
          <span className="text-[#F3F0F2] text-left truncate">
            START · {formatUpperMonthDay(flow.startDate)}
          </span>
          <span className="text-[#FACC15] text-center truncate">
            {formatUpperMonthDay(flow.todayDate)} (TODAY · {hasGroupTarget ? 'IDEAL' : 'AVG'}{' '}
            {Math.round(flow.idealTodayPct)}%)
          </span>
          <span className="text-[#F3F0F2] text-right truncate">
            {hasGroupTarget
              ? `TARGET · ${formatUpperMonthDay(flow.targetDate)}`
              : `END · ${formatUpperMonthDay(flow.todayDate)}`}
          </span>
        </div>
      </div>

      {/* Interactive Member Legend Bar */}
      <footer className="px-gutter-xl py-gutter-md border-t border-[#242428] flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-sm overflow-x-auto sm:overflow-visible sm:flex-wrap pb-1 sm:pb-0">
          {flow.legendMembers.map((member) => {
            const isSelected = isolatedMemberKey === member.memberKey;
            const isHighlighted = activeMemberKey === member.memberKey || isSelected;
            const dotColor = member.isCompleted ? '#22C55E' : member.color;
            const deltaText = member.isCompleted
              ? 'Done'
              : formatSignedDeltaPct(member.latestDeviationPct);

            return (
              <button
                key={member.memberKey}
                type="button"
                aria-pressed={isSelected}
                onMouseEnter={() => onHoverMember(member.memberKey)}
                onMouseLeave={() => onHoverMember(null)}
                onClick={() => {
                  setIsolatedMemberKey((prev) =>
                    prev === member.memberKey ? null : member.memberKey,
                  );
                }}
                className={`shrink-0 inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-md border font-mono text-mono-sm transition-colors duration-state-change tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                  isHighlighted
                    ? 'bg-[#231B00] border-[#FACC15] text-[#FACC15]'
                    : member.isCurrentUser
                      ? 'bg-[#1A1A1E] border-[#FACC15] text-[#FACC15]'
                      : 'bg-[#1A1A1E] border-[#242428] text-[#F3F0F2] hover:border-[#303032]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
                <span>
                  {getShortMemberLabel(member)} · {deltaText}
                </span>
              </button>
            );
          })}
        </div>

        <span className="font-label text-label-md text-[#929093] shrink-0">
          {isolatedMemberKey ? 'Click member again to show all' : 'Click a member to isolate'}
        </span>
      </footer>
    </section>
  );
}
