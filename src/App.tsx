import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useSocialData } from './hooks/useSocialData';
import { useTrackerData } from './hooks/useTrackerData';
import { AddPlaylistModal } from './components/AddPlaylistModal';
import { AppShell, type AppNavRoute } from './components/AppShell';
import { CreateGroupModal } from './components/CreateGroupModal';
import { InviteFriendsModal } from './components/InviteFriendsModal';
import { FriendProfilePage } from './pages/FriendProfilePage';
import { FriendsPage } from './pages/FriendsPage';
import { GroupDetailPage } from './pages/GroupDetailPage';
import { GroupsDirectoryPage } from './pages/GroupsDirectoryPage';
import { MyPlaylistsPage } from './pages/MyPlaylistsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PersonalChecklistPage } from './pages/PersonalChecklistPage';
import { PlaylistWorkspacePage } from './pages/PlaylistWorkspacePage';
import { ProfilePage } from './pages/ProfilePage';
import { StudyPlansPage } from './pages/StudyPlansPage';
import type { StudyGroupSummary } from './types/social';

interface ParsedLocation {
  pathname: string;
  search: string;
}

function readLocation(): ParsedLocation {
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

function getActiveNav(pathname: string, isAddModalOpen: boolean): AppNavRoute {
  if (isAddModalOpen || pathname === '/add-playlist') return 'add-playlist';
  if (pathname.startsWith('/playlist')) return 'playlists';
  if (pathname === '/study-plans') return 'study-plans';
  if (pathname === '/checklist') return 'checklist';
  if (pathname.startsWith('/groups') || pathname.startsWith('/join/')) return 'groups';
  if (pathname.startsWith('/friends')) return 'friends';
  if (pathname === '/profile') return 'profile';
  return 'overview';
}

function extractWorkspacePlaylistId(pathname: string): string | null {
  const match = /^\/playlists?\/([^/]+)$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractGroupSlug(pathname: string): string | null {
  const match = /^\/(?:groups|join)\/([^/]+)$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractFriendUserId(pathname: string): string | null {
  const match = /^\/friends\/([^/]+)$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function TrackerAppContent() {
  const { user, needsReauth, authError, signInWithGoogle, dismissReauthPrompt } = useAuth();
  const [location, setLocation] = useState<ParsedLocation>(readLocation);
  const [isAddModalOpen, setIsAddModalOpen] = useState(
    () => window.location.pathname === '/add-playlist',
  );
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [inviteModalGroup, setInviteModalGroup] = useState<StudyGroupSummary | null>(null);

  const tracker = useTrackerData();
  const social = useSocialData();

  useEffect(() => {
    const onPopState = () => {
      const next = readLocation();
      setLocation(next);
      setIsAddModalOpen(next.pathname === '/add-playlist');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    setIsAddModalOpen(false);
    const url = new URL(to, window.location.origin);
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
    setLocation({ pathname: url.pathname, search: url.search });
  }, []);

  const openAddPlaylistModal = useCallback(() => {
    setIsAddModalOpen(true);
  }, []);

  const closeAddPlaylistModal = useCallback(() => {
    setIsAddModalOpen(false);
    if (window.location.pathname === '/add-playlist') {
      navigate('/playlists');
    }
  }, [navigate]);

  const workspacePlaylistId = extractWorkspacePlaylistId(location.pathname);
  const groupSlug = extractGroupSlug(location.pathname);
  const friendUserId = extractFriendUserId(location.pathname);
  const studyPlanPlaylistParam = new URLSearchParams(location.search).get('playlist');
  const activeNav = getActiveNav(location.pathname, isAddModalOpen);

  const handleJoinGroupAndSync = useCallback(
    async (identifier: string) => {
      const joined = await social.joinGroup(identifier);
      await tracker.refreshData();
      return joined;
    },
    [social.joinGroup, tracker.refreshData],
  );

  const handleCreateGroupAndSync = useCallback(
    async (params: {
      name: string;
      slug: string;
      youtubePlaylistId?: string;
      playlistUrl?: string;
      targetStartDate?: string | null;
      targetEndDate?: string | null;
    }) => {
      const created = await social.createGroup(params);
      await tracker.refreshData();
      return created;
    },
    [social.createGroup, tracker.refreshData],
  );

  function renderPage() {
    if (tracker.isLoading && tracker.userPlaylists.length === 0 && tracker.tasks.length === 0) {
      return (
        <main className="p-page-margin">
          <div className="bp-card rounded-md p-gutter-xl flex items-center gap-gutter-md">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 shrink-0" aria-hidden="true" />
            <span className="font-body text-body-sm text-on-surface-muted">
              Loading your study workspace...
            </span>
          </div>
        </main>
      );
    }

    if (workspacePlaylistId) {
      return (
        <PlaylistWorkspacePage
          youtubePlaylistId={workspacePlaylistId}
          playlists={tracker.playlists}
          workspaceLoadingId={tracker.workspaceLoadingId}
          onLoadWorkspace={tracker.loadWorkspace}
          onToggleCheckpoint={tracker.toggleCheckpoint}
          onChangePlaybackSpeed={tracker.changePlaybackSpeed}
          onNavigate={navigate}
        />
      );
    }

    if (location.pathname === '/playlists' || location.pathname === '/add-playlist') {
      return (
        <MyPlaylistsPage
          playlists={tracker.playlists}
          primaryPlaylistId={tracker.profile?.primary_playlist_id ?? null}
          onNavigate={navigate}
          onOpenAddPlaylist={openAddPlaylistModal}
          onDeletePlaylist={tracker.deletePlaylist}
          onSelectPrimaryPlaylist={tracker.selectPrimaryPlaylist}
        />
      );
    }

    if (location.pathname === '/study-plans') {
      return (
        <StudyPlansPage
          playlists={tracker.playlists}
          preselectedPlaylistId={studyPlanPlaylistParam}
          onSaveStudyPlan={tracker.saveStudyPlan}
          onDeleteStudyPlan={tracker.deleteStudyPlan}
          onNavigate={navigate}
          onOpenAddPlaylist={openAddPlaylistModal}
        />
      );
    }

    if (location.pathname === '/checklist') {
      return (
        <PersonalChecklistPage
          tasks={tracker.tasks}
          taskStats={tracker.taskStats}
          onAddTask={tracker.addTask}
          onToggleTask={tracker.toggleTask}
          onUpdateTaskDeadline={tracker.updateTaskDeadline}
          onDeleteTask={tracker.deleteTask}
        />
      );
    }

    if (location.pathname === '/profile') {
      return (
        <ProfilePage
          profileDetails={social.profileDetails}
          playlists={tracker.playlists}
          groupsCount={social.groups.length}
          onUpdateProfile={social.updateProfile}
          onNavigate={navigate}
        />
      );
    }

    if (groupSlug) {
      return (
        <GroupDetailPage
          slugOrCode={groupSlug}
          groups={social.groups}
          leaderboardsByGroupId={social.leaderboardsByGroupId}
          paceFlowByGroupId={social.paceFlowByGroupId}
          onJoinGroup={handleJoinGroupAndSync}
          onLoadLeaderboard={social.loadLeaderboard}
          onSaveGroupGoal={social.saveGroupGoal}
          onToggleAnonymous={social.toggleGroupAnonymous}
          onLeaveGroup={social.leaveGroup}
          onOpenInviteFriends={(group) => setInviteModalGroup(group)}
          onNavigate={navigate}
        />
      );
    }

    if (location.pathname === '/groups') {
      return (
        <GroupsDirectoryPage
          groups={social.groups}
          groupInvites={social.groupInvites}
          onJoinGroup={handleJoinGroupAndSync}
          onRespondGroupInvite={social.respondGroupInvite}
          onOpenCreateGroup={() => setIsCreateGroupOpen(true)}
          onOpenInviteFriends={(group) => setInviteModalGroup(group)}
          onNavigate={navigate}
        />
      );
    }

    if (friendUserId) {
      return <FriendProfilePage targetUserId={friendUserId} onNavigate={navigate} />;
    }

    if (location.pathname === '/friends') {
      return (
        <FriendsPage
          currentUserId={user?.id ?? ''}
          myFriendCode={social.profileDetails?.friend_code ?? null}
          friends={social.friends}
          friendRequests={social.friendRequests}
          groups={social.groups}
          onSendFriendRequest={social.sendFriendReq}
          onRespondFriendRequest={social.respondFriendReq}
          onRemoveFriend={social.removeFriendById}
          onNavigate={navigate}
        />
      );
    }

    return (
      <OverviewPage
        playlists={tracker.playlists}
        primaryPlaylist={tracker.primaryPlaylist}
        overviewKPIs={tracker.overviewKPIs}
        tasks={tracker.tasks}
        taskStats={tracker.taskStats}
        onAddTask={tracker.addTask}
        onToggleTask={tracker.toggleTask}
        onNavigate={navigate}
        onOpenAddPlaylist={openAddPlaylistModal}
        protectionNotice={tracker.lastProtectionNotice}
        onViewProtectionDetails={() => tracker.setStreakPopoverOpen(true)}
        onDismissProtectionNotice={tracker.dismissProtectionNotice}
      />
    );
  }

  return (
    <AppShell
      activeNav={activeNav}
      onNavigate={navigate}
      onOpenAddPlaylist={openAddPlaylistModal}
      profile={tracker.profile}
      streakStats={tracker.streakStats}
      streakProtection={tracker.streakProtection}
      isStreakPopoverOpen={tracker.isStreakPopoverOpen}
      onToggleStreakPopover={tracker.toggleStreakPopover}
      onCloseStreakPopover={() => tracker.setStreakPopoverOpen(false)}
      primaryDeadline={tracker.primaryDeadline}
      allPlansCompleted={tracker.allPlansCompleted}
      tasks={tracker.tasks}
      taskStats={tracker.taskStats}
      onAddTask={tracker.addTask}
      onToggleTask={tracker.toggleTask}
      error={tracker.error ?? social.error}
      onClearError={() => {
        tracker.clearError();
        social.clearError();
      }}
      isOnline={tracker.isOnline}
      isSyncing={tracker.isSyncing}
      pendingSyncCount={tracker.pendingSyncCount}
      failedSyncCount={tracker.failedSyncCount}
      syncLastError={tracker.syncLastError}
      onSyncNow={tracker.syncNow}
      needsReauth={needsReauth}
      reauthMessage={authError}
      onReauth={() => void signInWithGoogle()}
      onDismissReauth={dismissReauthPrompt}
    >
      {renderPage()}

      <AddPlaylistModal
        isOpen={isAddModalOpen}
        isOnline={tracker.isOnline}
        onClose={closeAddPlaylistModal}
        onPreview={tracker.previewPlaylist}
        onImport={tracker.importPlaylist}
        onImported={(youtubePlaylistId) => {
          setIsAddModalOpen(false);
          navigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
        }}
      />

      <CreateGroupModal
        isOpen={isCreateGroupOpen}
        onClose={() => setIsCreateGroupOpen(false)}
        playlists={tracker.playlists}
        onCreateGroup={handleCreateGroupAndSync}
        onOpenGroup={(slug) => {
          setIsCreateGroupOpen(false);
          navigate(`/groups/${encodeURIComponent(slug)}`);
        }}
      />

      <InviteFriendsModal
        isOpen={Boolean(inviteModalGroup)}
        onClose={() => setInviteModalGroup(null)}
        group={inviteModalGroup}
        friends={social.friends}
        currentUserId={user?.id ?? ''}
      />
    </AppShell>
  );
}

export function App() {
  return (
    <AuthProvider>
      <TrackerAppContent />
    </AuthProvider>
  );
}

export default App;
