/**
 * Anti-scrub 5-second bucket watch tracker for the in-app YouTube IFrame player.
 *
 * - Samples currentTime every 1s while PLAYING (never paused on window blur).
 * - Rejects seeks/scrubs where |currentTime - lastSampledTime| > 3.5s.
 * - Buffers newly watched 5-second bucket indices and flushes every 30s,
 *   on PAUSED, ENDED, video switch, or unmount.
 */

export interface WatchHeartbeatPayload {
  newBuckets: number[];
  currentPositionSec: number;
  playbackRate: number;
}

export interface WatchTrackerOptions {
  durationSec: number;
  initialWatchedBuckets?: number[];
  getCurrentTime: () => number | null;
  getPlaybackRate: () => number;
  onFlush: (payload: WatchHeartbeatPayload) => Promise<void> | void;
  onLocalProgress?: (localWatchedPct: number) => void;
}

const SAMPLE_INTERVAL_MS = 1000;
const FLUSH_INTERVAL_MS = 30000;
const BUCKET_SIZE_SEC = 5;
const MAX_TICK_JUMP_SEC = 3.5;

export class WatchTracker {
  private readonly durationSec: number;
  private readonly knownBuckets: Set<number>;
  private readonly pendingBuckets = new Set<number>();
  private readonly getCurrentTime: () => number | null;
  private readonly getPlaybackRate: () => number;
  private readonly onFlush: (payload: WatchHeartbeatPayload) => Promise<void> | void;
  private readonly onLocalProgress?: (localWatchedPct: number) => void;

  private isPlaying = false;
  private lastSampledTime: number | null = null;
  private sampleTimer: ReturnType<typeof setInterval> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private isFlushing = false;
  private disposed = false;

  constructor(options: WatchTrackerOptions) {
    this.durationSec = Math.max(0, Math.floor(options.durationSec));
    this.knownBuckets = new Set(options.initialWatchedBuckets ?? []);
    this.getCurrentTime = options.getCurrentTime;
    this.getPlaybackRate = options.getPlaybackRate;
    this.onFlush = options.onFlush;
    this.onLocalProgress = options.onLocalProgress;
  }

  public setPlaying(playing: boolean): void {
    if (this.disposed) return;

    if (playing && !this.isPlaying) {
      this.isPlaying = true;
      const nowTime = this.getCurrentTime();
      this.lastSampledTime = nowTime !== null && Number.isFinite(nowTime) ? nowTime : null;
      this.startTimers();
    } else if (!playing && this.isPlaying) {
      this.isPlaying = false;
      this.stopTimers();
      void this.flush(true);
    }
  }

  public handleEnded(): void {
    if (this.disposed) return;
    this.sampleTick();
    this.isPlaying = false;
    this.stopTimers();
    void this.flush(true);
  }

  public async flush(includePosition = false): Promise<void> {
    if (this.isFlushing) return;

    const currentTime = this.getCurrentTime();
    const posSec =
      currentTime !== null && Number.isFinite(currentTime)
        ? Math.max(0, Math.floor(currentTime))
        : 0;

    if (this.pendingBuckets.size === 0 && !includePosition) {
      return;
    }

    const bucketsToSend = Array.from(this.pendingBuckets).sort((a, b) => a - b);
    if (bucketsToSend.length === 0 && posSec <= 0) {
      return;
    }

    this.pendingBuckets.clear();
    this.isFlushing = true;

    try {
      await this.onFlush({
        newBuckets: bucketsToSend,
        currentPositionSec: posSec,
        playbackRate: this.getPlaybackRate(),
      });
    } catch {
      // Re-queue buckets so transient network failures do not lose watch time.
      for (const bucket of bucketsToSend) {
        if (!this.knownBuckets.has(bucket)) {
          this.pendingBuckets.add(bucket);
        } else {
          this.pendingBuckets.add(bucket);
        }
      }
    } finally {
      this.isFlushing = false;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.isPlaying = false;
    this.stopTimers();
    void this.flush(true);
  }

  private startTimers(): void {
    if (!this.sampleTimer) {
      this.sampleTimer = setInterval(() => this.sampleTick(), SAMPLE_INTERVAL_MS);
    }
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => {
        void this.flush(false);
      }, FLUSH_INTERVAL_MS);
    }
  }

  private stopTimers(): void {
    if (this.sampleTimer) {
      clearInterval(this.sampleTimer);
      this.sampleTimer = null;
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private sampleTick(): void {
    if (!this.isPlaying || this.disposed) return;

    const currentTime = this.getCurrentTime();
    if (currentTime === null || !Number.isFinite(currentTime) || currentTime < 0) {
      return;
    }

    if (this.lastSampledTime === null) {
      this.lastSampledTime = currentTime;
      return;
    }

    const delta = Math.abs(currentTime - this.lastSampledTime);
    if (delta > MAX_TICK_JUMP_SEC) {
      // User scrubbed or jumped: reset anchor without awarding skipped buckets.
      this.lastSampledTime = currentTime;
      return;
    }

    this.lastSampledTime = currentTime;

    const maxBucket = Math.floor(Math.max(this.durationSec - 1, 0) / BUCKET_SIZE_SEC);
    const bucket = Math.min(maxBucket, Math.max(0, Math.floor(currentTime / BUCKET_SIZE_SEC)));

    if (!this.knownBuckets.has(bucket)) {
      this.knownBuckets.add(bucket);
      this.pendingBuckets.add(bucket);
      if (this.onLocalProgress && this.durationSec > 0) {
        const estimatedSec = Math.min(this.durationSec, this.knownBuckets.size * BUCKET_SIZE_SEC);
        const pct = Math.min(100, Math.round((estimatedSec / this.durationSec) * 100));
        this.onLocalProgress(pct);
      }
    }
  }
}
