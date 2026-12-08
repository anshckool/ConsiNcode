import { useCallback, useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { useTrackerData } from './hooks/useTrackerData';
import { AddPlaylistModal } from './components/AddPlaylistModal';
import { AppShell, type AppNavRoute } from './components/AppShell';
import { MyPlaylistsPage } from './pages/MyPlaylistsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PersonalChecklistPage } from './pages/PersonalChecklistPage';
import { PlaylistWorkspacePage } from './pages/PlaylistWorkspacePage';
import { StudyPlansPage } from './pages/StudyPlansPage';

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
  return 'overview';
}

function extractWorkspacePlaylistId(pathname: string): string | null {
  const match = /^\/playlists?\/([^/]+)$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function TrackerAppContent() {
  const [location, setLocation] = useState<ParsedLocation>(readLocation);
  const [isAddModalOpen, setIsAddModalOpen] = useState(
    () => window.location.pathname === '/add-playlist',
  );

  const tracker = useTrackerData();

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
  const studyPlanPlaylistParam = new URLSearchParams(location.search).get('playlist');
  const activeNav = getActiveNav(location.pathname, isAddModalOpen);

  function renderPage() {
    if (tracker.isLoading && tracker.userPlaylists.length === 0 && tracker.tasks.length === 0) {
      return (
        <main className="p-page-margin">
          <div className="bg-surface border border-border rounded-lg p-gutter-xl flex items-center gap-gutter-md">
            <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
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
      primaryDeadline={tracker.primaryDeadline}
      tasks={tracker.tasks}
      taskStats={tracker.taskStats}
      onAddTask={tracker.addTask}
      onToggleTask={tracker.toggleTask}
      error={tracker.error}
      onClearError={tracker.clearError}
    >
      {renderPage()}

      <AddPlaylistModal
        isOpen={isAddModalOpen}
        onClose={closeAddPlaylistModal}
        onPreview={tracker.previewPlaylist}
        onImport={tracker.importPlaylist}
        onImported={(youtubePlaylistId) => {
          setIsAddModalOpen(false);
          navigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
        }}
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
