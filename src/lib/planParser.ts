/**
 * Pure client-side study plan parser for .txt, .md, .csv, and .json files.
 * Extracts targetDays / targetDate, dailyMode ('lectures' | 'time'), and dailyTarget
 * along with preview warnings so the user can review before saving.
 */

export type DailyPlanMode = 'lectures' | 'time';
export type PlanFileFormat = 'json' | 'csv' | 'text' | 'empty';

export interface ParsedStudyPlan {
  targetDays: number | null;
  targetDate: string | null;
  startDate: string | null;
  dailyMode: DailyPlanMode | null;
  dailyTarget: number | null;
  title: string | null;
  detectedFormat: PlanFileFormat;
}

export interface StudyPlanParseResult {
  parsed: ParsedStudyPlan;
  warnings: string[];
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function buildIsoDateIfValid(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utcMs = Date.UTC(year, month - 1, day);
  const date = new Date(utcMs);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeDateString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD or YYYY/MM/DD (optionally followed by ISO time)
  const isoMatch = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(trimmed);
  if (isoMatch) {
    return buildIsoDateIfValid(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // Month DD, YYYY (e.g., "Jan 6, 2027", "March 14, 2027")
  const monthFirstMatch = /\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,|\s)\s*(\d{4})\b/.exec(
    trimmed,
  );
  if (monthFirstMatch) {
    const month = MONTH_MAP[monthFirstMatch[1].toLowerCase()];
    if (month) {
      return buildIsoDateIfValid(Number(monthFirstMatch[3]), month, Number(monthFirstMatch[2]));
    }
  }

  // DD Month YYYY (e.g., "6 Jan 2027", "14 March, 2027")
  const dayFirstMatch = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})(?:,|\s)\s*(\d{4})\b/.exec(
    trimmed,
  );
  if (dayFirstMatch) {
    const month = MONTH_MAP[dayFirstMatch[2].toLowerCase()];
    if (month) {
      return buildIsoDateIfValid(Number(dayFirstMatch[3]), month, Number(dayFirstMatch[1]));
    }
  }

  // Numeric MM/DD/YYYY or DD/MM/YYYY
  const slashMatch = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/.exec(trimmed);
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    if (first > 12) {
      return buildIsoDateIfValid(year, second, first);
    }
    return buildIsoDateIfValid(year, first, second);
  }

  return null;
}

function normalizeModeValue(raw: unknown): DailyPlanMode | null {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toLowerCase();
  if (/^(lectures?|videos?|episodes?|eps?|checkpoints?|lessons?)$/.test(val)) {
    return 'lectures';
  }
  if (/^(time|minutes?|mins?|m|hours?|hrs?|h)$/.test(val)) {
    return 'time';
  }
  return null;
}

function convertDurationToDays(amount: number, unitRaw: string | undefined): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = (unitRaw ?? 'days').toLowerCase();
  if (unit.startsWith('w')) return Math.round(amount * 7);
  if (unit.startsWith('mo')) return Math.round(amount * 30);
  return Math.round(amount);
}

interface ParsedDailyValue {
  dailyMode: DailyPlanMode | null;
  dailyTarget: number | null;
  invalidReason?: string;
}

function parseDailyCommitmentExpression(raw: unknown): ParsedDailyValue {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) {
      return { dailyMode: null, dailyTarget: null, invalidReason: 'Daily target must be greater than 0.' };
    }
    return { dailyMode: null, dailyTarget: raw };
  }

  if (typeof raw !== 'string') {
    return { dailyMode: null, dailyTarget: null };
  }

  const text = raw.trim();
  if (!text) return { dailyMode: null, dailyTarget: null };

  // Compound hours + minutes (e.g., "1h 30m / day", "1 hr 30 mins per day")
  const compoundMatch =
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/i.exec(text);
  if (compoundMatch) {
    const hours = Number(compoundMatch[1]);
    const mins = Number(compoundMatch[2]);
    const totalMins = Math.round(hours * 60 + mins);
    if (totalMins <= 0) {
      return { dailyMode: 'time', dailyTarget: null, invalidReason: 'Daily time target must be greater than 0.' };
    }
    return { dailyMode: 'time', dailyTarget: totalMins };
  }

  // Hours only (e.g., "1.5 hours / day", "1h/day")
  const hoursMatch = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?:\s*(?:\/|per)\s*day)?\b/i.exec(text);
  if (hoursMatch) {
    const mins = Math.round(Number(hoursMatch[1]) * 60);
    if (mins <= 0) {
      return { dailyMode: 'time', dailyTarget: null, invalidReason: 'Daily time target must be greater than 0.' };
    }
    return { dailyMode: 'time', dailyTarget: mins };
  }

  // Minutes (e.g., "45 mins / day", "45m/day", "45 minutes")
  const minsMatch = /(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|min|m)(?:\s*(?:\/|per)\s*day)?\b/i.exec(text);
  if (minsMatch) {
    const mins = Math.round(Number(minsMatch[1]));
    if (mins <= 0) {
      return { dailyMode: 'time', dailyTarget: null, invalidReason: 'Daily time target must be greater than 0.' };
    }
    return { dailyMode: 'time', dailyTarget: mins };
  }

  // Lectures / videos (e.g., "2 lectures / day", "3 videos per day")
  const lectureMatch =
    /(\d+(?:\.\d+)?)\s*(?:lectures?|videos?|episodes?|eps?|checkpoints?|lessons?)(?:\s*(?:\/|per)\s*day)?\b/i.exec(
      text,
    );
  if (lectureMatch) {
    const count = Number(lectureMatch[1]);
    if (count <= 0) {
      return { dailyMode: 'lectures', dailyTarget: null, invalidReason: 'Daily lectures target must be greater than 0.' };
    }
    return { dailyMode: 'lectures', dailyTarget: count };
  }

  // Shorthand "2/day" or "2 / day" without time unit -> lectures
  const perDayMatch = /^(\d+(?:\.\d+)?)\s*(?:\/|per)\s*day\b/i.exec(text);
  if (perDayMatch) {
    const count = Number(perDayMatch[1]);
    if (count <= 0) {
      return { dailyMode: 'lectures', dailyTarget: null, invalidReason: 'Daily target must be greater than 0.' };
    }
    return { dailyMode: 'lectures', dailyTarget: count };
  }

  // Bare number
  const bareNum = /^(-?\d+(?:\.\d+)?)$/.exec(text);
  if (bareNum) {
    const num = Number(bareNum[1]);
    if (!Number.isFinite(num) || num <= 0) {
      return { dailyMode: null, dailyTarget: null, invalidReason: 'Daily target must be greater than 0.' };
    }
    return { dailyMode: null, dailyTarget: num };
  }

  return { dailyMode: null, dailyTarget: null };
}

function parseDaysExpression(raw: unknown): { days: number | null; invalidReason?: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) {
      return { days: null, invalidReason: 'Target days must be greater than 0.' };
    }
    return { days: Math.round(raw) };
  }
  if (typeof raw !== 'string') return { days: null };

  const trimmed = raw.trim();
  if (!trimmed) return { days: null };

  const withUnit = /^(-?\d+(?:\.\d+)?)\s*(days?|d|weeks?|wks?|w|months?|mos?)?$/i.exec(trimmed);
  if (withUnit) {
    const amount = Number(withUnit[1]);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { days: null, invalidReason: 'Target timeframe must be greater than 0.' };
    }
    return { days: convertDurationToDays(amount, withUnit[2]) };
  }

  const inline = /(\d+(?:\.\d+)?)\s*(days?|weeks?|wks?|months?|mos?)\b/i.exec(trimmed);
  if (inline) {
    return { days: convertDurationToDays(Number(inline[1]), inline[2]) };
  }

  return { days: null };
}

function addWarningUnique(warnings: string[], message: string): void {
  if (!warnings.includes(message)) {
    warnings.push(message);
  }
}

function parseScheduleEntries(
  rows: ReadonlyArray<Record<string, unknown>>,
  warnings: string[],
): Omit<ParsedStudyPlan, 'detectedFormat'> {
  let maxDay: number | null = null;
  let startDate: string | null = null;
  let targetDate: string | null = null;
  let explicitMode: DailyPlanMode | null = null;
  let title: string | null = null;

  const lectureVals: number[] = [];
  const minuteVals: number[] = [];

  for (const row of rows) {
    const lowered: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      lowered[k.trim().toLowerCase().replace(/[\s_-]+/g, '')] = v;
    }

    if (!title && typeof (lowered.title ?? lowered.plan ?? lowered.course) === 'string') {
      title = String(lowered.title ?? lowered.plan ?? lowered.course).trim() || null;
    }

    const rawDay = lowered.day ?? lowered.daynumber ?? lowered.dayindex;
    if (rawDay !== undefined && rawDay !== null && rawDay !== '') {
      const dayNum = Number(rawDay);
      if (Number.isFinite(dayNum) && dayNum > 0) {
        maxDay = maxDay === null ? Math.round(dayNum) : Math.max(maxDay, Math.round(dayNum));
      }
    }

    const rawDate = lowered.date ?? lowered.plandate;
    if (rawDate !== undefined && rawDate !== null && String(rawDate).trim() !== '') {
      const iso = normalizeDateString(String(rawDate));
      if (iso) {
        if (!startDate || iso < startDate) startDate = iso;
        if (!targetDate || iso > targetDate) targetDate = iso;
      }
    }

    const rowMode = normalizeModeValue(lowered.dailymode ?? lowered.mode ?? lowered.unit);
    if (rowMode) explicitMode = rowMode;

    const rawLectures =
      lowered.lectures ??
      lowered.targetlectures ??
      lowered.videos ??
      lowered.checkpoints ??
      lowered.count;
    if (rawLectures !== undefined && rawLectures !== null && String(rawLectures).trim() !== '') {
      const parsed = parseDailyCommitmentExpression(
        typeof rawLectures === 'number' ? rawLectures : String(rawLectures),
      );
      if (parsed.dailyTarget !== null && (parsed.dailyMode === null || parsed.dailyMode === 'lectures')) {
        lectureVals.push(parsed.dailyTarget);
      }
    }

    const rawMins = lowered.minutes ?? lowered.mins ?? lowered.duration ?? lowered.time;
    if (rawMins !== undefined && rawMins !== null && String(rawMins).trim() !== '') {
      const parsed = parseDailyCommitmentExpression(
        typeof rawMins === 'number' ? rawMins : String(rawMins),
      );
      if (parsed.dailyTarget !== null) {
        minuteVals.push(parsed.dailyTarget);
      }
    }

    const rawHours = lowered.hours ?? lowered.hrs;
    if (rawHours !== undefined && rawHours !== null && String(rawHours).trim() !== '') {
      const h = Number(rawHours);
      if (Number.isFinite(h) && h > 0) {
        minuteVals.push(Math.round(h * 60));
      }
    }
  }

  let dailyMode: DailyPlanMode | null = explicitMode;
  let dailyTarget: number | null = null;

  const chooseValues = (values: number[], mode: DailyPlanMode): void => {
    if (values.length === 0) return;
    dailyMode = mode;
    const sum = values.reduce((acc, v) => acc + v, 0);
    const avg = sum / values.length;
    dailyTarget = Math.round(avg * 10) / 10;
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    if (minVal !== maxVal) {
      const unitLabel = mode === 'lectures' ? 'lectures' : 'mins';
      addWarningUnique(
        warnings,
        `Daily values varied across rows (${minVal}-${maxVal} ${unitLabel}); averaged to ${dailyTarget} ${unitLabel}/day.`,
      );
    }
  };

  if (dailyMode === 'time' && minuteVals.length > 0) {
    chooseValues(minuteVals, 'time');
  } else if (dailyMode === 'lectures' && lectureVals.length > 0) {
    chooseValues(lectureVals, 'lectures');
  } else if (lectureVals.length > 0) {
    chooseValues(lectureVals, 'lectures');
  } else if (minuteVals.length > 0) {
    chooseValues(minuteVals, 'time');
  }

  const targetDays = maxDay ?? (rows.length > 0 ? rows.length : null);

  return {
    targetDays,
    targetDate,
    startDate,
    dailyMode,
    dailyTarget,
    title,
  };
}

function applyKeyValueField(
  state: Omit<ParsedStudyPlan, 'detectedFormat'>,
  rawKey: string,
  rawValue: unknown,
  warnings: string[],
): void {
  const key = rawKey.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!key || rawValue === undefined || rawValue === null) return;

  if (key === 'title' || key === 'name' || key === 'playlisttitle' || key === 'course') {
    const str = String(rawValue).trim();
    if (str) state.title = str;
    return;
  }

  if (
    key === 'targetdays' ||
    key === 'plantargetdays' ||
    key === 'durationdays' ||
    key === 'completiondays' ||
    key === 'completiongoal' ||
    key === 'targettimeframe' ||
    key === 'timeframe' ||
    key === 'duration' ||
    key === 'days'
  ) {
    const parsed = parseDaysExpression(rawValue);
    if (parsed.days !== null) {
      state.targetDays = parsed.days;
    } else if (parsed.invalidReason) {
      addWarningUnique(warnings, parsed.invalidReason);
    }
    return;
  }

  if (
    key === 'targetdate' ||
    key === 'plantargetdate' ||
    key === 'deadline' ||
    key === 'enddate' ||
    key === 'finishdate' ||
    key === 'duedate'
  ) {
    const iso = normalizeDateString(String(rawValue));
    if (iso) {
      state.targetDate = iso;
    } else if (String(rawValue).trim()) {
      addWarningUnique(warnings, `Could not parse target date "${String(rawValue).trim()}".`);
    }
    return;
  }

  if (key === 'startdate' || key === 'planstartdate' || key === 'begindate') {
    const iso = normalizeDateString(String(rawValue));
    if (iso) {
      state.startDate = iso;
    } else if (String(rawValue).trim()) {
      addWarningUnique(warnings, `Could not parse start date "${String(rawValue).trim()}".`);
    }
    return;
  }

  if (key === 'dailymode' || key === 'plandailymode' || key === 'mode' || key === 'unit') {
    const mode = normalizeModeValue(rawValue);
    if (mode) {
      state.dailyMode = mode;
    } else if (String(rawValue).trim()) {
      addWarningUnique(warnings, `Unrecognized daily mode "${String(rawValue).trim()}".`);
    }
    return;
  }

  if (key === 'lecturesperday' || key === 'videosperday' || key === 'dailylectures') {
    const num = Number(typeof rawValue === 'string' ? rawValue.replace(/[^\d.-]/g, '') : rawValue);
    if (Number.isFinite(num) && num > 0) {
      state.dailyMode = 'lectures';
      state.dailyTarget = num;
    } else {
      addWarningUnique(warnings, 'Daily lectures target must be greater than 0.');
    }
    return;
  }

  if (key === 'minutesperday' || key === 'minsperday' || key === 'dailyminutes') {
    const num = Number(typeof rawValue === 'string' ? rawValue.replace(/[^\d.-]/g, '') : rawValue);
    if (Number.isFinite(num) && num > 0) {
      state.dailyMode = 'time';
      state.dailyTarget = Math.round(num);
    } else {
      addWarningUnique(warnings, 'Daily minutes target must be greater than 0.');
    }
    return;
  }

  if (key === 'hoursperday' || key === 'hrsperday') {
    const num = Number(typeof rawValue === 'string' ? rawValue.replace(/[^\d.-]/g, '') : rawValue);
    if (Number.isFinite(num) && num > 0) {
      state.dailyMode = 'time';
      state.dailyTarget = Math.round(num * 60);
    } else {
      addWarningUnique(warnings, 'Daily hours target must be greater than 0.');
    }
    return;
  }

  if (
    key === 'dailytarget' ||
    key === 'plandailytarget' ||
    key === 'dailycommitment' ||
    key === 'commitment' ||
    key === 'dailygoal' ||
    key === 'pace' ||
    key === 'target'
  ) {
    const parsed = parseDailyCommitmentExpression(rawValue);
    if (parsed.invalidReason) {
      addWarningUnique(warnings, parsed.invalidReason);
    }
    if (parsed.dailyMode) state.dailyMode = parsed.dailyMode;
    if (parsed.dailyTarget !== null) state.dailyTarget = parsed.dailyTarget;
  }
}

function parseJsonPlan(rawJson: unknown, warnings: string[]): Omit<ParsedStudyPlan, 'detectedFormat'> {
  if (Array.isArray(rawJson)) {
    const objects = rawJson.filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    );
    return parseScheduleEntries(objects, warnings);
  }

  if (!rawJson || typeof rawJson !== 'object') {
    addWarningUnique(warnings, 'JSON study plan must be an object or schedule array.');
    return {
      targetDays: null,
      targetDate: null,
      startDate: null,
      dailyMode: null,
      dailyTarget: null,
      title: null,
    };
  }

  const root = rawJson as Record<string, unknown>;
  const unwrapped =
    (root.studyPlan && typeof root.studyPlan === 'object' && !Array.isArray(root.studyPlan)
      ? (root.studyPlan as Record<string, unknown>)
      : null) ??
    (root.plan && typeof root.plan === 'object' && !Array.isArray(root.plan)
      ? (root.plan as Record<string, unknown>)
      : null) ??
    root;

  const state: Omit<ParsedStudyPlan, 'detectedFormat'> = {
    targetDays: null,
    targetDate: null,
    startDate: null,
    dailyMode: null,
    dailyTarget: null,
    title: null,
  };

  for (const [k, v] of Object.entries(unwrapped)) {
    if (Array.isArray(v)) continue;
    applyKeyValueField(state, k, v, warnings);
  }

  const nestedArray = unwrapped.schedule ?? unwrapped.days ?? unwrapped.entries;
  if (Array.isArray(nestedArray)) {
    const objects = nestedArray.filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    );
    if (objects.length > 0) {
      const fromSchedule = parseScheduleEntries(objects, warnings);
      state.targetDays = state.targetDays ?? fromSchedule.targetDays;
      state.targetDate = state.targetDate ?? fromSchedule.targetDate;
      state.startDate = state.startDate ?? fromSchedule.startDate;
      state.dailyMode = state.dailyMode ?? fromSchedule.dailyMode;
      state.dailyTarget = state.dailyTarget ?? fromSchedule.dailyTarget;
      state.title = state.title ?? fromSchedule.title;
    }
  }

  return state;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function looksLikeCsv(lines: string[], fileName?: string): boolean {
  if (fileName && fileName.toLowerCase().endsWith('.csv')) return true;
  if (lines.length < 2) return false;
  const rows = lines.map(splitCsvLine);
  const firstLen = rows[0].length;
  if (firstLen < 2) return false;
  const matchingRows = rows.filter((r) => r.length === firstLen).length;
  if (matchingRows < Math.ceil(rows.length * 0.8)) return false;

  // Avoid misclassifying "Key: Jan 6, 2027" prose lines as 2-column CSV.
  if (firstLen === 2 && rows.some((r) => /:\s*/.test(r[0]))) {
    return false;
  }
  return true;
}

function parseCsvPlan(lines: string[], warnings: string[]): Omit<ParsedStudyPlan, 'detectedFormat'> {
  const rows = lines.map(splitCsvLine);
  const state: Omit<ParsedStudyPlan, 'detectedFormat'> = {
    targetDays: null,
    targetDate: null,
    startDate: null,
    dailyMode: null,
    dailyTarget: null,
    title: null,
  };

  if (rows.length === 0) return state;

  const headerNorm = rows[0].map((c) => c.toLowerCase().replace(/[\s_-]+/g, ''));
  const isScheduleHeader =
    headerNorm.includes('day') ||
    headerNorm.includes('date') ||
    headerNorm.includes('lectures') ||
    headerNorm.includes('videos') ||
    headerNorm.includes('minutes') ||
    headerNorm.includes('mins');

  const isKeyValuePairHeader =
    rows[0].length === 2 &&
    (headerNorm[0] === 'field' ||
      headerNorm[0] === 'key' ||
      headerNorm[0] === 'setting' ||
      headerNorm[0] === 'name' ||
      headerNorm[0] === 'property');

  const isAllTwoColumnKeyValue = !isScheduleHeader && rows.every((r) => r.length === 2);

  if (isKeyValuePairHeader || isAllTwoColumnKeyValue) {
    const startIdx = isKeyValuePairHeader ? 1 : 0;
    for (let i = startIdx; i < rows.length; i += 1) {
      applyKeyValueField(state, rows[i][0], rows[i][1], warnings);
    }
    return state;
  }

  // Horizontal single-record config CSV (e.g., "targetDays,dailyMode,dailyTarget\n30,lectures,2")
  const hasConfigHeader = headerNorm.some((h) =>
    [
      'targetdays',
      'targetdate',
      'dailymode',
      'dailytarget',
      'plantargetdate',
      'plandailymode',
      'plandailytarget',
    ].includes(h),
  );
  if (hasConfigHeader && rows.length >= 2) {
    for (let col = 0; col < rows[0].length; col += 1) {
      applyKeyValueField(state, rows[0][col], rows[1][col], warnings);
    }
    return state;
  }

  // Tabular daily schedule CSV
  const headers = rows[0];
  const objects: Record<string, unknown>[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = rows[r][c] ?? '';
    }
    objects.push(obj);
  }
  return parseScheduleEntries(objects, warnings);
}

function parseTextPlan(text: string, warnings: string[]): Omit<ParsedStudyPlan, 'detectedFormat'> {
  const state: Omit<ParsedStudyPlan, 'detectedFormat'> = {
    targetDays: null,
    targetDate: null,
    startDate: null,
    dailyMode: null,
    dailyTarget: null,
    title: null,
  };

  const lines = text.split(/\r?\n/);
  let maxScheduleDay: number | null = null;
  const scheduleDailyValues: Array<{ mode: DailyPlanMode | null; value: number }> = [];

  // Pre-extract any quoted/JSON-like "key": value pairs (handles malformed JSON fallback).
  const quotedKvRegex = /"([A-Za-z][A-Za-z0-9 _-]{1,36})"\s*:\s*("([^"]*)"|-?\d+(?:\.\d+)?)/g;
  for (const match of text.matchAll(quotedKvRegex)) {
    const rawKey = match[1];
    const rawVal = match[3] !== undefined ? match[3] : Number(match[2]);
    applyKeyValueField(state, rawKey, rawVal, warnings);
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Markdown heading title
    if (!state.title && /^#\s+(.+)$/.test(line)) {
      state.title = line.replace(/^#+\s*/, '').trim();
      continue;
    }

    // Track "Day N: ..." schedule rows without letting "Day 1" overwrite targetDays
    const dayRowMatch = /^(?:[-*]\s*)?day\s+(\d+)\b(?:\s*\([^)]*\))?\s*[:\-]\s*(.+)$/i.exec(line);
    if (dayRowMatch) {
      const dayNum = Number(dayRowMatch[1]);
      if (Number.isFinite(dayNum) && dayNum > 0) {
        maxScheduleDay = maxScheduleDay === null ? dayNum : Math.max(maxScheduleDay, dayNum);
      }
      const rowCommitment = parseDailyCommitmentExpression(dayRowMatch[2]);
      if (rowCommitment.dailyTarget !== null) {
        scheduleDailyValues.push({
          mode: rowCommitment.dailyMode,
          value: rowCommitment.dailyTarget,
        });
      }
      continue;
    }

    // Split inline comma/semicolon-separated key:value segments while preserving "Jan 6, 2027".
    const segments = line.split(/;\s*|,\s*(?=[A-Za-z][A-Za-z0-9 _-]{1,32}\s*[:=])/);
    for (const seg of segments) {
      const segment = seg.trim();
      if (!segment || segment.startsWith('{') || segment.startsWith('[')) continue;

      const kvMatch = /^(?:[-*]\s*)?([A-Za-z][A-Za-z0-9 _/-]{1,36})\s*[:=]\s*(.+)$/.exec(segment);
      if (kvMatch) {
        const key = kvMatch[1].trim().toLowerCase().replace(/[\s_-]+/g, '');
        const val = kvMatch[2].trim();

        if (
          key === 'goal' ||
          key === 'target' ||
          key === 'plan' ||
          key === 'targetgoal' ||
          key === 'targettimeframe'
        ) {
          const daysMatch = /(\d+(?:\.\d+)?)\s*(days?|weeks?|wks?|months?|mos?)\b/i.exec(val);
          if (daysMatch) {
            const days = convertDurationToDays(Number(daysMatch[1]), daysMatch[2]);
            if (days !== null) state.targetDays = days;
          }
          const iso = normalizeDateString(val);
          if (iso) state.targetDate = iso;
          const dailyCheck = parseDailyCommitmentExpression(val);
          if (dailyCheck.dailyTarget !== null && dailyCheck.dailyMode !== null) {
            state.dailyTarget = state.dailyTarget ?? dailyCheck.dailyTarget;
            state.dailyMode = state.dailyMode ?? dailyCheck.dailyMode;
          }
          continue;
        }

        applyKeyValueField(state, kvMatch[1], val, warnings);
      }
    }
  }

  // Whole-text fallback extraction for natural-language sentences
  if (state.targetDate === null) {
    const labeledDateRegex =
      /(?:target\s*date|deadline|finish(?:\s*by|\s*date)?|end\s*date|due(?:\s*date)?|complete\s+by|\bby)\s*[:=\-]?\s*([A-Za-z0-9,\s/-]{6,28})/gi;
    for (const m of text.matchAll(labeledDateRegex)) {
      const candidate = normalizeDateString(m[1]);
      if (candidate) {
        state.targetDate = candidate;
        break;
      }
    }
  }

  if (state.startDate === null) {
    const startDateRegex =
      /(?:start\s*date|begin(?:\s*date)?|starting(?:\s*on)?)\s*[:=\-]?\s*([A-Za-z0-9,\s/-]{6,28})/gi;
    for (const m of text.matchAll(startDateRegex)) {
      const candidate = normalizeDateString(m[1]);
      if (candidate) {
        state.startDate = candidate;
        break;
      }
    }
  }

  if (state.targetDays === null) {
    const sentenceDuration =
      /(?:finish|complete|done|goal|study|target)\s+(?:in|within|over|for)\s+(\d+(?:\.\d+)?)\s*(days?|weeks?|wks?|months?|mos?)\b/i.exec(
        text,
      ) ??
      /\b(\d+(?:\.\d+)?)\s*(days?|weeks?|wks?|months?|mos?)\s*(?:plan|goal|target|timeframe|challenge|schedule)\b/i.exec(
        text,
      ) ??
      /(\d+(?:\.\d+)?)\s*(days?|weeks?|wks?|months?|mos?)\s*[•|]/i.exec(text);

    if (sentenceDuration) {
      state.targetDays = convertDurationToDays(Number(sentenceDuration[1]), sentenceDuration[2]);
    }
  }

  if (state.dailyTarget === null) {
    // Check explicit compound time / hours / minutes / lectures per day anywhere in prose
    const prosePatterns = [
      /\d+(?:\.\d+)?\s*(?:hours?|hrs?|h)\s*\d+(?:\.\d+)?\s*(?:minutes?|mins?|m)\s*(?:\/|per)\s*day\b/i,
      /\d+(?:\.\d+)?\s*(?:hours?|hrs?|h)\s*(?:\/|per)\s*day\b/i,
      /\d+(?:\.\d+)?\s*(?:minutes?|mins?|min|m)\s*(?:\/|per)\s*day\b/i,
      /\d+(?:\.\d+)?\s*(?:lectures?|videos?|episodes?|eps?|checkpoints?|lessons?)\s*(?:\/|per)\s*day\b/i,
    ];
    for (const pattern of prosePatterns) {
      const m = pattern.exec(text);
      if (m) {
        const parsed = parseDailyCommitmentExpression(m[0]);
        if (parsed.dailyTarget !== null) {
          state.dailyTarget = parsed.dailyTarget;
          state.dailyMode = state.dailyMode ?? parsed.dailyMode;
          break;
        }
      }
    }
  }

  if (state.targetDays === null && maxScheduleDay !== null) {
    state.targetDays = maxScheduleDay;
  }

  if (state.dailyTarget === null && scheduleDailyValues.length > 0) {
    const sum = scheduleDailyValues.reduce((acc, item) => acc + item.value, 0);
    state.dailyTarget = Math.round((sum / scheduleDailyValues.length) * 10) / 10;
    const detectedMode = scheduleDailyValues.find((item) => item.mode !== null)?.mode ?? null;
    state.dailyMode = state.dailyMode ?? detectedMode;
  }

  return state;
}

/**
 * Parses an uploaded .txt, .md, .csv, or .json study plan file client-side.
 * Returns structured plan fields plus preview warnings for confirmation.
 */
export function parseStudyPlanFile(
  fileText: string,
  fileName?: string,
): StudyPlanParseResult {
  const warnings: string[] = [];
  const cleaned = (fileText ?? '').replace(/^\uFEFF/, '').trim();

  if (!cleaned) {
    return {
      parsed: {
        targetDays: null,
        targetDate: null,
        startDate: null,
        dailyMode: null,
        dailyTarget: null,
        title: null,
        detectedFormat: 'empty',
      },
      warnings: ['The uploaded study plan file is empty.'],
    };
  }

  let detectedFormat: PlanFileFormat = 'text';
  let extracted: Omit<ParsedStudyPlan, 'detectedFormat'> | null = null;

  const looksJson =
    cleaned.startsWith('{') ||
    cleaned.startsWith('[') ||
    Boolean(fileName && fileName.toLowerCase().endsWith('.json'));

  if (looksJson) {
    try {
      const parsedJson = JSON.parse(cleaned);
      detectedFormat = 'json';
      extracted = parseJsonPlan(parsedJson, warnings);
    } catch {
      addWarningUnique(
        warnings,
        'File appears to be JSON but could not be parsed; falling back to text extraction.',
      );
    }
  }

  if (!extracted) {
    const nonEmptyLines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (looksLikeCsv(nonEmptyLines, fileName)) {
      detectedFormat = 'csv';
      extracted = parseCsvPlan(nonEmptyLines, warnings);
    } else {
      detectedFormat = 'text';
      extracted = parseTextPlan(cleaned, warnings);
    }
  }

  if (extracted.targetDays === null && extracted.targetDate === null) {
    addWarningUnique(warnings, 'Could not find a target timeframe (days) or target date.');
  }
  if (extracted.dailyTarget === null) {
    addWarningUnique(warnings, 'Could not find a daily target (lectures/day or minutes/day).');
  }
  if (extracted.dailyMode === null) {
    addWarningUnique(warnings, "Could not determine daily mode ('lectures' or 'time').");
  }

  return {
    parsed: {
      ...extracted,
      detectedFormat,
    },
    warnings,
  };
}
