import { useEffect, useRef, useState } from 'react';
import { WatchTracker, type WatchHeartbeatPayload } from '../lib/watchTracker';
import type { PlaylistVideo, UserCheckpoint, WatchHeartbeatResult } from '../types/database';

interface YTPlayerInstance {
  destroy: () => void;
  getCurrentTime: () => number;
  getPlaybackRate: () => number;
  setPlaybackRate: (rate: number) => void;
  getAvailablePlaybackRates?: () => number[];
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeAPI(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment.'));
  }

  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }

  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );

    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API loaded without YT.Player.'));
      }
    };

    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface YouTubeWatchPlayerProps {
  youtubePlaylistId: string;
  video: PlaylistVideo;
  checkpoint?: UserCheckpoint;
  playbackSpeed: number;
  onSendHeartbeat: (
    youtubePlaylistId: string,
    videoId: string,
    payload: WatchHeartbeatPayload,
  ) => Promise<WatchHeartbeatResult | null>;
  onClose: () => void;
}

export function YouTubeWatchPlayer({
  youtubePlaylistId,
  video,
  checkpoint,
  playbackSpeed,
  onSendHeartbeat,
  onClose,
}: YouTubeWatchPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const trackerRef = useRef<WatchTracker | null>(null);
  const speedRef = useRef(playbackSpeed);
  speedRef.current = playbackSpeed;

  const onSendHeartbeatRef = useRef(onSendHeartbeat);
  onSendHeartbeatRef.current = onSendHeartbeat;

  const [loadError, setLoadError] = useState<string | null>(null);

  const serverVerifiedPct =
    video.duration_sec > 0
      ? Math.min(
          100,
          Math.round(((checkpoint?.verified_watched_sec ?? 0) / video.duration_sec) * 100),
        )
      : checkpoint?.is_verified
        ? 100
        : 0;

  const [displayPct, setDisplayPct] = useState<number>(serverVerifiedPct);
  const isVerified = Boolean(checkpoint?.is_verified);

  useEffect(() => {
    setDisplayPct((prev) => Math.max(prev, serverVerifiedPct));
  }, [serverVerifiedPct]);

  useEffect(() => {
    setDisplayPct(serverVerifiedPct);
  }, [video.id]);

  // Sync playback rate when playlist speed changes while player is mounted
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.setPlaybackRate(playbackSpeed);
    } catch {
      // Ignore if player is not yet ready
    }
  }, [playbackSpeed]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);

    const mountHost = containerRef.current;
    if (!mountHost) return;

    // Create a dedicated child div for YT.Player so React's ref container stays intact
    mountHost.innerHTML = '';
    const playerEl = document.createElement('div');
    playerEl.className = 'w-full h-full';
    mountHost.appendChild(playerEl);

    const resumeSec =
      checkpoint &&
      checkpoint.last_position_sec > 5 &&
      video.duration_sec > 15 &&
      checkpoint.last_position_sec < video.duration_sec - 10
        ? Math.floor(checkpoint.last_position_sec)
        : 0;

    const tracker = new WatchTracker({
      durationSec: video.duration_sec,
      initialWatchedBuckets: checkpoint?.watched_buckets ?? [],
      getCurrentTime: () => {
        try {
          return playerRef.current ? playerRef.current.getCurrentTime() : null;
        } catch {
          return null;
        }
      },
      getPlaybackRate: () => {
        try {
          return playerRef.current ? playerRef.current.getPlaybackRate() : speedRef.current;
        } catch {
          return speedRef.current;
        }
      },
      onLocalProgress: (pct) => {
        if (!cancelled) {
          setDisplayPct((prev) => Math.max(prev, pct));
        }
      },
      onFlush: async (payload) => {
        const result = await onSendHeartbeatRef.current(youtubePlaylistId, video.id, payload);
        if (result && !cancelled) {
          setDisplayPct(result.watch_pct);
        }
      },
    });
    trackerRef.current = tracker;

    loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled) return;

        const playerVars: Record<string, string | number> = {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        };
        if (resumeSec > 0) {
          playerVars.start = resumeSec;
        }

        const instance = new YT.Player(playerEl, {
          videoId: video.youtube_video_id,
          playerVars,
          events: {
            onReady: (event) => {
              if (cancelled) return;
              try {
                event.target.setPlaybackRate(speedRef.current);
              } catch {
                // Ignore unsupported rate errors
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              if (event.data === YT.PlayerState.PLAYING) {
                try {
                  event.target.setPlaybackRate(speedRef.current);
                } catch {
                  // Ignore
                }
                tracker.setPlaying(true);
              } else if (event.data === YT.PlayerState.PAUSED) {
                tracker.setPlaying(false);
              } else if (event.data === YT.PlayerState.ENDED) {
                tracker.handleEnded();
              }
            },
          },
        });

        playerRef.current = instance;
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load YouTube player.');
        }
      });

    return () => {
      cancelled = true;
      tracker.dispose();
      trackerRef.current = null;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      }
      mountHost.innerHTML = '';
    };
  }, [youtubePlaylistId, video.id, video.youtube_video_id, video.duration_sec]);

  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
    video.youtube_video_id,
  )}&list=${encodeURIComponent(youtubePlaylistId)}`;

  return (
    <div className="bg-surface border border-border rounded-lg overflow-hidden">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm border-b border-border bg-surface-elevated">
        <div className="min-w-0 flex items-center gap-gutter-sm">
          <span className="font-mono text-mono-sm text-primary tabular-nums shrink-0">
            #{String(video.position).padStart(2, '0')}
          </span>
          <h3 className="font-body text-body-sm font-medium text-on-surface truncate">
            {video.title}
          </h3>
        </div>

        <div className="flex items-center gap-gutter-sm shrink-0">
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface text-label-md font-body text-on-surface-muted hover:text-on-surface hover:border-border-subtle transition-colors"
          >
            <span>Open on YouTube</span>
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">
              open_in_new
            </span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface text-label-md font-body text-on-surface-muted hover:text-on-surface hover:border-border-subtle transition-colors"
          >
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">
              close
            </span>
            <span>Close Player</span>
          </button>
        </div>
      </div>

      {/* 16:9 Player Container */}
      <div className="relative w-full aspect-video bg-background">
        <div ref={containerRef} className="w-full h-full" />
        {loadError && (
          <div className="absolute inset-0 flex items-center justify-center p-gutter-lg bg-background text-center">
            <p className="font-body text-body-sm text-on-surface-muted">{loadError}</p>
          </div>
        )}
      </div>

      {/* Slim Verified Watch Progress Bar */}
      <div className="px-gutter-md py-gutter-sm border-t border-border bg-surface">
        <div className="flex items-center justify-between gap-gutter-md mb-1.5">
          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {isVerified ? (
              <span className="inline-flex items-center gap-1 text-success font-medium">
                <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                  check
                </span>
                <span>Verified</span>
              </span>
            ) : (
              `Verified watch: ${displayPct}% (Auto-checks at 85%)`
            )}
          </span>
          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {playbackSpeed}x speed
          </span>
        </div>
        <div className="w-full h-1.5 bg-surface-elevated rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              isVerified ? 'bg-success' : 'bg-primary'
            }`}
            style={{ width: `${Math.min(100, Math.max(0, displayPct))}%` }}
          />
        </div>
      </div>
    </div>
  );
}
