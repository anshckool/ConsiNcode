import { useEffect, useState, type FormEvent } from 'react';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';
import { normalizeSlug } from '../services/socialService';
import { getLocalDateYYYYMMDD } from '../services/trackerService';

interface CreateGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  playlists: EnrichedUserPlaylist[];
  onCreateGroup: (params: {
    name: string;
    slug: string;
    youtubePlaylistId?: string;
    playlistUrl?: string;
    targetStartDate?: string | null;
    targetEndDate?: string | null;
  }) => Promise<{
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  }>;
  onOpenGroup: (slug: string) => void;
}

export function CreateGroupModal({
  isOpen,
  onClose,
  playlists,
  onCreateGroup,
  onOpenGroup,
}: CreateGroupModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [showGoalFields, setShowGoalFields] = useState(false);
  const [targetStartDate, setTargetStartDate] = useState('');
  const [targetEndDate, setTargetEndDate] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdGroup, setCreatedGroup] = useState<{
    id: string;
    name: string;
    slug: string;
    join_code: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'link' | 'code' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setSlug('');
    setSlugTouched(false);
    setSelectedPlaylistId(playlists[0]?.youtubePlaylistId ?? '');
    setPlaylistUrl('');
    setShowGoalFields(false);
    setTargetStartDate(getLocalDateYYYYMMDD());
    setTargetEndDate('');
    setError(null);
    setCreatedGroup(null);
    setCopiedField(null);
  }, [isOpen, playlists]);

  if (!isOpen) return null;

  function handleNameChange(value: string) {
    setName(value);
    if (!slugTouched) {
      setSlug(normalizeSlug(value));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const normalizedSlug = normalizeSlug(slug || trimmedName);

    if (!trimmedName) {
      setError('Please enter a group name.');
      return;
    }
    if (!normalizedSlug) {
      setError('Please enter a valid short link slug.');
      return;
    }
    if (!playlistUrl.trim() && !selectedPlaylistId) {
      setError('Please select a playlist or paste a YouTube playlist URL.');
      return;
    }

    const effectiveStart = showGoalFields && targetEndDate ? targetStartDate || getLocalDateYYYYMMDD() : null;
    const effectiveEnd = showGoalFields && targetEndDate ? targetEndDate : null;
    if (effectiveStart && effectiveEnd && effectiveEnd < effectiveStart) {
      setError('Target end date must be on or after target start date.');
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      const created = await onCreateGroup({
        name: trimmedName,
        slug: normalizedSlug,
        youtubePlaylistId: playlistUrl.trim() ? undefined : selectedPlaylistId,
        playlistUrl: playlistUrl.trim() || undefined,
        targetStartDate: effectiveStart,
        targetEndDate: effectiveEnd,
      });
      setCreatedGroup(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create study group.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleCopy(text: string, field: 'link' | 'code') {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
  }

  const originHost =
    typeof window !== 'undefined' ? window.location.host : 'consincode.pages.dev';
  const originUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://consincode.pages.dev';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-modal-title"
      className="fixed inset-0 z-50 bg-background/80 flex items-center justify-center p-gutter-xl"
    >
      <div className="w-full max-w-lg bg-surface border border-border rounded-lg flex flex-col">
        <div className="px-gutter-xl py-gutter-lg border-b border-border flex items-center justify-between gap-gutter-md">
          <h2 id="create-group-modal-title" className="font-headline text-headline-md text-on-surface">
            {createdGroup ? 'Study Group Created' : 'Create Study Group'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined icon-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {createdGroup ? (
          <div className="p-gutter-xl flex flex-col gap-gutter-lg">
            <div className="bg-surface-elevated border border-border rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
              <span className="font-title text-title-md text-on-surface">{createdGroup.name}</span>
              <span className="font-body text-body-sm text-on-surface-muted">
                Share the invite link or 6-character join code with your classmates.
              </span>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                Invite Link
              </span>
              <div className="flex items-center gap-gutter-sm">
                <span className="flex-1 min-w-0 truncate px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-mono text-mono-sm text-on-surface">
                  {`${originUrl}/groups/${createdGroup.slug}`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      `${originUrl}/groups/${createdGroup.slug}`,
                      'link',
                    )
                  }
                  className="px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle shrink-0"
                >
                  {copiedField === 'link' ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                Join Code
              </span>
              <div className="flex items-center gap-gutter-sm">
                <span className="px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-mono text-mono-md text-primary tabular-nums">
                  {createdGroup.join_code}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(createdGroup.join_code, 'code')}
                  className="px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle"
                >
                  {copiedField === 'code' ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            </div>

            <div className="pt-gutter-md border-t border-border flex items-center justify-end gap-gutter-md">
              <button
                type="button"
                onClick={onClose}
                className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface-muted hover:text-on-surface"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => onOpenGroup(createdGroup.slug)}
                className="px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md font-label text-label-lg hover:opacity-90"
              >
                Open Group →
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-gutter-xl flex flex-col gap-gutter-lg">
            {error ? (
              <div
                role="alert"
                className="bg-surface-elevated border border-error rounded-md px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface"
              >
                {error}
              </div>
            ) : null}

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="modal-group-name" className="font-label text-label-md text-on-surface">
                Group Name
              </label>
              <input
                id="modal-group-name"
                type="text"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g., ECE 50 Study Squad"
                className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-md text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="modal-short-link" className="font-label text-label-md text-on-surface">
                Short Link
              </label>
              <div className="flex items-center bg-surface-elevated border border-border rounded-md overflow-hidden focus-within:border-primary">
                <span className="px-gutter-md py-gutter-sm bg-background border-r border-border font-mono text-mono-sm text-on-surface-muted shrink-0">
                  {originHost}/groups/
                </span>
                <input
                  id="modal-short-link"
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                  }}
                  placeholder="ece-50"
                  className="flex-1 min-w-0 px-gutter-md py-gutter-sm bg-transparent border-0 font-mono text-mono-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:ring-0"
                />
              </div>
            </div>

            <div className="flex flex-col gap-gutter-sm">
              <label
                htmlFor="modal-playlist-select"
                className="font-label text-label-md text-on-surface"
              >
                Attach YouTube Playlist
              </label>
              {playlists.length > 0 ? (
                <select
                  id="modal-playlist-select"
                  value={selectedPlaylistId}
                  onChange={(e) => setSelectedPlaylistId(e.target.value)}
                  disabled={Boolean(playlistUrl.trim())}
                  className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-md text-on-surface disabled:opacity-50 focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {playlists.map((item) => (
                    <option key={item.youtubePlaylistId} value={item.youtubePlaylistId}>
                      {item.playlist?.title ?? item.youtubePlaylistId}
                      {item.playlist?.channel_name ? ` • ${item.playlist.channel_name}` : ''}
                    </option>
                  ))}
                </select>
              ) : null}
              <input
                id="modal-playlist-url"
                type="url"
                value={playlistUrl}
                onChange={(e) => setPlaylistUrl(e.target.value)}
                placeholder="Or paste a YouTube URL (https://www.youtube.com/playlist?list=...)"
                aria-label="Paste a YouTube playlist URL"
                className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-sm">
              <button
                type="button"
                aria-expanded={showGoalFields}
                onClick={() => setShowGoalFields((prev) => !prev)}
                className="flex items-center justify-between gap-gutter-sm text-left font-label text-label-md text-on-surface hover:text-primary transition-colors duration-state-change"
              >
                <span>Optional: Set Group Target Date</span>
                <span className="font-mono text-mono-sm text-on-surface-muted">
                  {showGoalFields ? 'Hide' : '+ Add'}
                </span>
              </button>

              {showGoalFields ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs border-t border-border">
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="modal-group-goal-start"
                      className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted"
                    >
                      Start Date
                    </label>
                    <input
                      id="modal-group-goal-start"
                      type="date"
                      value={targetStartDate}
                      onChange={(e) => setTargetStartDate(e.target.value)}
                      className="w-full px-gutter-md py-gutter-xs bg-surface border border-border rounded-md font-mono text-mono-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="modal-group-goal-end"
                      className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted"
                    >
                      Target Date
                    </label>
                    <input
                      id="modal-group-goal-end"
                      type="date"
                      value={targetEndDate}
                      onChange={(e) => setTargetEndDate(e.target.value)}
                      className="w-full px-gutter-md py-gutter-xs bg-surface border border-border rounded-md font-mono text-mono-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <div className="pt-gutter-md border-t border-border flex items-center justify-end gap-gutter-md">
              <button
                type="button"
                onClick={onClose}
                className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md font-label text-label-lg hover:opacity-90 disabled:opacity-50 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {isSubmitting ? 'Creating...' : 'Create Group'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
