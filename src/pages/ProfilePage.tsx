import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';
import { formatDurationHM, getInitials } from '../services/socialService';
import type { ProfileDetails, ProfileVisibility } from '../types/social';

interface ProfilePageProps {
  profileDetails: ProfileDetails | null;
  playlists: EnrichedUserPlaylist[];
  groupsCount: number;
  onUpdateProfile: (
    patch: Partial<{
      display_name: string | null;
      bio: string | null;
      current_focus: string | null;
      profile_visibility: ProfileVisibility;
      default_anonymous: boolean;
    }>,
  ) => Promise<ProfileDetails>;
  onNavigate: (path: string) => void;
}

export function ProfilePage({
  profileDetails,
  playlists,
  groupsCount,
  onUpdateProfile,
  onNavigate,
}: ProfilePageProps) {
  const { user } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editFocus, setEditFocus] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const meta = user?.user_metadata as { full_name?: string; avatar_url?: string } | undefined;
  const email = profileDetails?.email ?? user?.email ?? 'student@consincode.dev';
  const displayName =
    profileDetails?.display_name?.trim() ||
    meta?.full_name?.trim() ||
    email.split('@')[0] ||
    'Student';
  const avatarUrl = profileDetails?.avatar_url ?? meta?.avatar_url ?? null;
  const bio = profileDetails?.bio?.trim() || '';
  const currentFocus = profileDetails?.current_focus?.trim() || '';
  const friendCode = profileDetails?.friend_code ?? null;
  const visibility = profileDetails?.profile_visibility ?? 'friends';
  const defaultAnon = Boolean(profileDetails?.default_anonymous);

  const totalCheckpointsDone = playlists.reduce(
    (sum, p) => sum + p.analytics.completedCount,
    0,
  );
  const totalTimeWatchedSec = playlists.reduce(
    (sum, p) => sum + p.analytics.rawCompletedSec,
    0,
  );
  const completedPlaylistsCount = playlists.filter((p) => p.status === 'completed').length;
  const activePlaylistsCount = playlists.length - completedPlaylistsCount;

  const joinedLabel = user?.created_at
    ? `Joined ${new Date(user.created_at).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      })}`
    : 'Active Learner';

  function startEditing() {
    setEditName(displayName);
    setEditBio(bio);
    setEditFocus(currentFocus);
    setLocalError(null);
    setIsEditing(true);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setLocalError(null);
    try {
      await onUpdateProfile({
        display_name: editName.trim() || displayName,
        bio: editBio.trim() || null,
        current_focus: editFocus.trim() || null,
      });
      setIsEditing(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setIsSaving(false);
    }
  }

  function handleCopyFriendCode() {
    if (!friendCode) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(friendCode).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1500);
  }

  async function handleVisibilityChange(next: ProfileVisibility) {
    if (next === visibility) return;
    setLocalError(null);
    try {
      await onUpdateProfile({ profile_visibility: next });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to update visibility.');
    }
  }

  async function handleToggleDefaultAnon() {
    setLocalError(null);
    try {
      await onUpdateProfile({ default_anonymous: !defaultAnon });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to update anonymous mode.');
    }
  }

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      {localError ? (
        <div
          role="alert"
          className="bg-surface-elevated border border-error rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-on-surface"
        >
          {localError}
        </div>
      ) : null}

      {/* 1. Full-Width Top Profile Header Card */}
      <section
        aria-label="Profile overview"
        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-xl">
          <div className="flex items-start gap-gutter-xl min-w-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="w-14 h-14 rounded-full border border-border object-cover shrink-0"
              />
            ) : (
              <div
                className="w-14 h-14 rounded-full bg-surface-elevated border border-border flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <span className="font-title text-title-md text-on-surface">
                  {getInitials(displayName)}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-gutter-sm min-w-0">
              <div>
                <h2 className="font-headline text-headline-lg text-on-surface leading-tight">
                  {displayName}
                </h2>
                <p className="font-body text-body-sm text-on-surface-muted">{email}</p>
              </div>
              <p className="font-body text-body-md text-on-surface">
                {bio || 'Add a short bio to share what you are studying.'}
              </p>
              <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
                <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
                  {profileDetails?.current_streak ?? 0}-day streak
                </span>
                <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface-muted tabular-nums">
                  {profileDetails?.total_active_days ?? 0} days active
                </span>
                <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface-muted tabular-nums">
                  {joinedLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="shrink-0 self-start md:self-center">
            <button
              type="button"
              onClick={() => (isEditing ? setIsEditing(false) : startEditing())}
              className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                {isEditing ? 'close' : 'edit'}
              </span>
              <span>{isEditing ? 'Cancel' : 'Edit Profile'}</span>
            </button>
          </div>
        </div>

        {isEditing ? (
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            className="pt-gutter-lg border-t border-border grid grid-cols-1 md:grid-cols-2 gap-gutter-md"
          >
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="profile-edit-name" className="font-label text-label-md text-on-surface">
                Display Name
              </label>
              <input
                id="profile-edit-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="profile-edit-focus" className="font-label text-label-md text-on-surface">
                Current Focus
              </label>
              <input
                id="profile-edit-focus"
                type="text"
                value={editFocus}
                onChange={(e) => setEditFocus(e.target.value)}
                placeholder="e.g., Finishing Sigma Web Dev before finals"
                className="px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-md text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
              />
            </div>

            <div className="md:col-span-2 flex flex-col gap-gutter-xs">
              <label htmlFor="profile-edit-bio" className="font-label text-label-md text-on-surface">
                Bio
              </label>
              <input
                id="profile-edit-bio"
                type="text"
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="e.g., ECE student learning Full-Stack Web Dev & DSA"
                className="px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-md text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
              />
            </div>

            <div className="md:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md font-label text-label-lg hover:opacity-90 disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* 2. Row of 4 Equal-Width KPI Stat Cards */}
      <section
        aria-label="Learning statistics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg"
      >
        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            CHECKPOINTS DONE
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {totalCheckpointsDone}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
            across {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
          </span>
        </article>

        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            TIME WATCHED
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {formatDurationHM(totalTimeWatchedSec)}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted">total study time</span>
        </article>

        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            PLAYLISTS COMPLETED
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {completedPlaylistsCount} / {playlists.length}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
            {activePlaylistsCount} currently active
          </span>
        </article>

        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            STUDY GROUPS
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {groupsCount}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted">active groups</span>
        </article>
      </section>

      {/* 3. Bottom 2-Column Split (~60% Left / ~40% Right) */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-gutter-lg items-start">
        {/* Left Card (~60%): ABOUT & LEARNING PROGRESS */}
        <article className="lg:col-span-3 bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-xl">
          <header className="pb-gutter-md border-b border-border flex items-center justify-between gap-gutter-md">
            <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              ABOUT &amp; LEARNING PROGRESS
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              {playlists.length} {playlists.length === 1 ? 'PLAYLIST' : 'PLAYLISTS'}
            </span>
          </header>

          <div className="bg-surface-elevated border border-border rounded-md p-gutter-lg flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              CURRENT FOCUS
            </span>
            <p className="font-body text-body-md text-on-surface">
              {currentFocus || 'No current focus set — click Edit Profile to add one.'}
            </p>
          </div>

          {playlists.length === 0 ? (
            <div className="flex items-center justify-between gap-gutter-md">
              <p className="font-body text-body-sm text-on-surface-muted">
                No playlists tracked yet.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/playlists')}
                className="font-label text-label-md text-primary hover:underline"
              >
                Go to My Playlists →
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-lg">
              {playlists.map((item, idx) => {
                const pct =
                  item.analytics.rawTotalSec > 0
                    ? Math.round((item.analytics.rawCompletedSec / item.analytics.rawTotalSec) * 100)
                    : Math.round(item.analytics.completionPercent);
                const isDone = pct >= 100;
                return (
                  <div
                    key={item.youtubePlaylistId}
                    className={`flex flex-col gap-gutter-sm ${
                      idx > 0 ? 'pt-gutter-md border-t border-border' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-gutter-md">
                      <div className="flex flex-col min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate(`/playlist/${encodeURIComponent(item.youtubePlaylistId)}`)
                          }
                          className="text-left font-title text-title-md text-on-surface hover:text-primary truncate transition-colors duration-state-change"
                        >
                          {item.playlist?.title ?? item.youtubePlaylistId}
                        </button>
                        <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                          {item.analytics.completedCount} / {item.analytics.totalVideos} checkpoints ·{' '}
                          {formatDurationHM(item.analytics.rawCompletedSec)} watched
                        </span>
                      </div>
                      <span
                        className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                          isDone ? 'text-success' : 'text-primary'
                        }`}
                      >
                        {pct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-surface-elevated rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isDone ? 'bg-success' : 'bg-primary'}`}
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        {/* Right Card (~40%): PRIVACY & FRIEND CODE */}
        <article className="lg:col-span-2 bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg">
          <header className="pb-gutter-md border-b border-border flex items-center justify-between gap-gutter-md">
            <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              PRIVACY &amp; FRIEND CODE
            </h2>
          </header>

          <div className="flex flex-col divide-y divide-border">
            {/* Row 1: Your Friend Code */}
            <div className="py-gutter-md first:pt-0 flex items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-on-surface">Your Friend Code</span>
                <span className="font-body text-body-sm text-on-surface-muted">
                  Share with classmates to connect
                </span>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
                  {friendCode ?? '—'}
                </span>
                <button
                  type="button"
                  disabled={!friendCode}
                  onClick={handleCopyFriendCode}
                  className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded font-label text-label-md text-on-surface hover:border-border-subtle disabled:opacity-50 transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            {/* Row 2: Profile Visibility */}
            <div className="py-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-on-surface">Profile Visibility</span>
                <span className="font-body text-body-sm text-on-surface-muted">
                  Who can view your playlist progress
                </span>
              </div>
              <div
                role="group"
                aria-label="Profile Visibility"
                className="grid grid-cols-2 gap-gutter-xs p-gutter-xs bg-background border border-border rounded-md"
              >
                <button
                  type="button"
                  aria-pressed={visibility === 'friends'}
                  onClick={() => void handleVisibilityChange('friends')}
                  className={`px-gutter-md py-gutter-sm rounded font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    visibility === 'friends'
                      ? 'bg-primary text-on-primary'
                      : 'bg-transparent text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  Friends Only
                </button>
                <button
                  type="button"
                  aria-pressed={visibility === 'groups'}
                  onClick={() => void handleVisibilityChange('groups')}
                  className={`px-gutter-md py-gutter-sm rounded font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    visibility === 'groups'
                      ? 'bg-primary text-on-primary'
                      : 'bg-transparent text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  Group Members
                </button>
              </div>
            </div>

            {/* Row 3: Default Anonymous Mode */}
            <div className="pt-gutter-lg pb-0 flex items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-on-surface">
                  Default Anonymous Mode
                </span>
                <span className="font-body text-body-sm text-on-surface-muted">
                  Hide name on group leaderboards
                </span>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <span className="font-label text-label-md text-on-surface-muted">
                  {defaultAnon ? 'On' : 'Off'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={defaultAnon}
                  aria-label="Default Anonymous Mode"
                  onClick={() => void handleToggleDefaultAnon()}
                  className={`w-10 h-6 rounded-full border p-0.5 flex items-center transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    defaultAnon
                      ? 'bg-primary border-primary'
                      : 'bg-surface-elevated border-border'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full transition-transform duration-state-change ${
                      defaultAnon
                        ? 'bg-on-primary translate-x-4'
                        : 'bg-on-surface-muted translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </article>
      </section>
    </main>
  );
}
