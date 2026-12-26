import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  SUPABASE_CONFIG_ERROR,
  supabase,
} from '../lib/supabase';
import { DownloadDesktopButton } from '../components/DownloadDesktopButton';
import { isDesktopMode, localDb } from '../lib/localDb';

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  authError: string | null;
  isOfflineSession: boolean;
  needsReauth: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: (options?: { force?: boolean }) => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  dismissReauthPrompt: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const OAUTH_RETURN_PATH_KEY = 'consincode_oauth_return_path';

function consumeOAuthReturnPath(): void {
  if (typeof window === 'undefined') return;
  try {
    const saved = window.sessionStorage.getItem(OAUTH_RETURN_PATH_KEY);
    if (saved && saved.startsWith('/') && saved !== '/' && window.location.pathname === '/') {
      window.sessionStorage.removeItem(OAUTH_RETURN_PATH_KEY);
      window.history.replaceState({}, '', saved);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } else if (saved) {
      window.sessionStorage.removeItem(OAUTH_RETURN_PATH_KEY);
    }
  } catch {
    // Ignore sessionStorage errors in restricted contexts.
  }
}

function useResetOnBfcacheRestore(onRestore: () => void): void {
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        onRestore();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [onRestore]);
}

function extractUrlAuthError(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const searchParams = new URLSearchParams(window.location.search);
  const hashString = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashString);

  return (
    searchParams.get('error_description') ??
    hashParams.get('error_description') ??
    searchParams.get('error') ??
    hashParams.get('error') ??
    null
  );
}

function GoogleLoginGate({
  errorMessage,
  isSigningIn,
  onSignIn,
}: {
  errorMessage: string | null;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
}) {
  return (
    <div className="min-h-screen bp-grid-bg text-on-surface flex items-center justify-center p-6 font-body antialiased">
      <div className="w-full max-w-sm bp-card rounded-md p-6 flex flex-col gap-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 border border-bp-blue bg-surface-elevated flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined icon-md text-bp-blue-soft" aria-hidden="true">
              architecture
            </span>
          </div>
          <div className="flex flex-col min-w-0 leading-none">
            <span className="font-headline text-headline-md font-bold text-on-surface tracking-tight">
              consiNcode
            </span>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-on-surface-muted mt-1">
              Playlist Learning Tracker • DWG-00
            </span>
          </div>
        </div>

        <div className="border-t border-bp-border-soft pt-5 flex flex-col gap-1.5">
          <h1 className="font-headline text-headline-md font-bold text-on-surface">
            Sign in to your study workspace
          </h1>
          <p className="font-body text-body-sm text-on-surface-muted">
            Sync YouTube playlists, video checkpoints, study plans, and learning streaks.
          </p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="bg-surface-elevated border border-red-500 rounded-md px-3 py-2.5 text-body-sm text-red-400"
          >
            {errorMessage}
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => void onSignIn()}
          disabled={isSigningIn || !isSupabaseConfigured}
          className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-md border border-bp-blue bg-bp-blue text-white font-mono text-mono-sm font-semibold transition-opacity duration-100 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-blue focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
            />
          </svg>
          <span>{isSigningIn ? 'Redirecting to Google...' : 'Continue with Google'}</span>
        </button>

        <DownloadDesktopButton variant="auth" />

        <p className="font-mono text-label-sm text-on-surface-muted text-center border-t border-bp-border-soft pt-4">
          Private per-account progress · Supabase Auth
        </p>
      </div>
    </div>
  );
}

function AuthLoadingScreen() {
  return (
    <div className="min-h-screen bp-grid-bg text-on-surface flex items-center justify-center p-6 font-body antialiased">
      <div className="w-full max-w-sm bp-card rounded-md px-5 py-4 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="w-2.5 h-2.5 rounded-full bg-bp-blue-soft shrink-0"
        />
        <span className="font-mono text-mono-sm text-on-surface-muted">
          Loading workspace session...
        </span>
      </div>
    </div>
  );
}

export interface AuthProviderProps {
  children: ReactNode;
  /**
   * When true (default), renders the flat dark Google Login gate instead of
   * children while the user is unauthenticated.
   */
  gateUnauthenticated?: boolean;
}

function buildOfflineUser(
  userId: string,
  profile?: { email?: string | null; display_name?: string | null } | null,
): User {
  return {
    id: userId,
    app_metadata: {},
    user_metadata: profile?.display_name ? { full_name: profile.display_name } : {},
    aud: 'authenticated',
    created_at: '',
    email: profile?.email ?? undefined,
  } as User;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function AuthProvider({
  children,
  gateUnauthenticated = true,
}: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(SUPABASE_CONFIG_ERROR);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [isOfflineSession, setIsOfflineSession] = useState<boolean>(false);
  const [needsReauth, setNeedsReauth] = useState<boolean>(false);

  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const isOfflineSessionRef = useRef<boolean>(false);
  isOfflineSessionRef.current = isOfflineSession;

  const resetSigningIn = useCallback(() => {
    setIsSigningIn(false);
  }, []);
  useResetOnBfcacheRestore(resetSigningIn);

  const dismissReauthPrompt = useCallback(() => {
    setNeedsReauth(false);
  }, []);

  useEffect(() => {
    if (!isDesktopMode() || !isSupabaseConfigured) {
      return;
    }

    const unsubscribe = localDb.onAuthCallback((payload) => {
      void (async () => {
        try {
          if (payload.error || payload.errorDescription) {
            setAuthError(
              payload.errorDescription || payload.error || 'Google sign-in failed.',
            );
            setIsSigningIn(false);
            return;
          }

          if (!payload.code) {
            setAuthError('No authorization code received from Google sign-in.');
            setIsSigningIn(false);
            return;
          }

          const { data, error } = await supabase.auth.exchangeCodeForSession(payload.code);
          if (error) {
            setAuthError(error.message);
            setIsSigningIn(false);
            return;
          }

          const nextSession = data.session ?? null;
          sessionRef.current = nextSession;
          setSession(nextSession);
          setUser(nextSession?.user ?? null);
          setIsOfflineSession(false);
          setNeedsReauth(false);
          setAuthError(null);

          if (nextSession?.user?.id) {
            await localDb.setLastUserId(nextSession.user.id);
          }
        } catch (err) {
          setAuthError(
            err instanceof Error ? err.message : 'Failed to complete Google sign-in.',
          );
        } finally {
          setIsSigningIn(false);
        }
      })();
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadOfflineDesktopUser = async (): Promise<boolean> => {
      if (!isDesktopMode()) {
        return false;
      }
      try {
        const lastUserId = await localDb.getLastUserId();
        if (!lastUserId || !isMounted) {
          return false;
        }
        let profile: { email?: string | null; display_name?: string | null } | null = null;
        try {
          const dashboard = await localDb.getDashboard(lastUserId);
          profile = dashboard.profile;
        } catch {
          // Proceed with minimal offline user if dashboard read fails.
        }
        if (!isMounted) return false;
        setSession(null);
        sessionRef.current = null;
        setUser(buildOfflineUser(lastUserId, profile));
        setIsOfflineSession(true);
        setAuthError(null);
        return true;
      } catch {
        return false;
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      if (nextSession) {
        sessionRef.current = nextSession;
        setSession(nextSession);
        setUser(nextSession.user);
        setIsOfflineSession(false);
        setNeedsReauth(false);
        setAuthError(null);
        consumeOAuthReturnPath();
        if (isDesktopMode()) {
          void localDb.setLastUserId(nextSession.user.id);
        }
      } else if (event === 'SIGNED_OUT') {
        sessionRef.current = null;
        setSession(null);
        setUser(null);
        setIsOfflineSession(false);
        setNeedsReauth(false);
      }
      setLoading(false);
    });

    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!isMounted) return;

        if (error) {
          if (isBrowserOffline() && (await loadOfflineDesktopUser())) {
            return;
          }
          setAuthError(error.message);
          setSession(null);
          setUser(null);
        } else {
          const initialSession = data.session;
          if (initialSession) {
            sessionRef.current = initialSession;
            setSession(initialSession);
            setUser(initialSession.user);
            setIsOfflineSession(false);
            consumeOAuthReturnPath();
            if (isDesktopMode()) {
              void localDb.setLastUserId(initialSession.user.id);
            }
          } else if (isBrowserOffline() && (await loadOfflineDesktopUser())) {
            return;
          } else {
            sessionRef.current = null;
            setSession(null);
            setUser(null);
            const urlError = extractUrlAuthError();
            if (urlError) {
              setAuthError(urlError);
            }
          }
        }
      } catch (err) {
        if (!isMounted) return;
        if (isBrowserOffline() && (await loadOfflineDesktopUser())) {
          return;
        }
        setAuthError(err instanceof Error ? err.message : 'Failed to load authentication session.');
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    })();

    const handleOnline = () => {
      if (!isMounted) return;
      if (!sessionRef.current && !isOfflineSessionRef.current) {
        return;
      }

      void (async () => {
        try {
          const { data, error } = await supabase.auth.refreshSession();
          if (!isMounted) return;

          if (error || !data.session) {
            if (isOfflineSessionRef.current || userRef.current) {
              setNeedsReauth(true);
              setAuthError(
                'Your session expired while offline. Please sign in again to sync your changes.',
              );
            }
            return;
          }

          sessionRef.current = data.session;
          setSession(data.session);
          setUser(data.session.user);
          setIsOfflineSession(false);
          setNeedsReauth(false);
          setAuthError(null);
          if (isDesktopMode()) {
            await localDb.setLastUserId(data.session.user.id);
          }
        } catch {
          if (!isMounted) return;
          if (isOfflineSessionRef.current || userRef.current) {
            setNeedsReauth(true);
            setAuthError(
              'Your session expired while offline. Please sign in again to sync your changes.',
            );
          }
        }
      })();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAuthError(SUPABASE_CONFIG_ERROR);
      return;
    }

    setAuthError(null);
    setIsSigningIn(true);

    try {
      if (isDesktopMode()) {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: 'http://127.0.0.1:47832/auth/callback',
            skipBrowserRedirect: true,
          },
        });

        if (error) {
          setAuthError(error.message);
          setIsSigningIn(false);
          return;
        }

        if (!data?.url) {
          setAuthError('Failed to generate Google sign-in URL.');
          setIsSigningIn(false);
          return;
        }

        await localDb.openExternal(data.url);
        return;
      }

      if (typeof window !== 'undefined') {
        const returnPath = `${window.location.pathname}${window.location.search}`;
        if (returnPath && returnPath !== '/') {
          window.sessionStorage.setItem(OAUTH_RETURN_PATH_KEY, returnPath);
        }
      }

      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : 'https://consincode.pages.dev';
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
        },
      });

      if (error) {
        setAuthError(error.message);
        setIsSigningIn(false);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to start Google sign-in.');
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async (options?: { force?: boolean }) => {
    if (!isSupabaseConfigured) {
      return;
    }

    const activeUserId = userRef.current?.id;
    if (isDesktopMode() && activeUserId && !options?.force) {
      try {
        const counts = await localDb.getOutboxCounts(activeUserId);
        const totalUnsynced = counts.pending + counts.failed;
        if (
          totalUnsynced > 0 &&
          typeof window !== 'undefined' &&
          typeof window.confirm === 'function'
        ) {
          const confirmed = window.confirm(
            `You have ${totalUnsynced} unsynced local change(s) in your outbox. They will stay saved locally for this account, but won't sync until you sign back in. Sign out anyway?`,
          );
          if (!confirmed) {
            return;
          }
        }
      } catch {
        // Proceed with sign-out if outbox count lookup fails.
      }
    }

    setAuthError(null);
    try {
      const { error } = await supabase.auth.signOut();
      if (error && !isBrowserOffline()) {
        setAuthError(error.message);
        return;
      }
    } catch (err) {
      if (!isBrowserOffline()) {
        setAuthError(err instanceof Error ? err.message : 'Failed to sign out.');
        return;
      }
    }

    if (isDesktopMode()) {
      // Never clear or mix another user's outbox; only clear last_user_id pointer.
      try {
        await localDb.setLastUserId(null);
      } catch {
        // Ignore IPC errors on sign-out.
      }
    }

    sessionRef.current = null;
    setSession(null);
    setUser(null);
    setIsOfflineSession(false);
    setNeedsReauth(false);
  }, []);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!isSupabaseConfigured) {
      return null;
    }

    if (isOfflineSessionRef.current && !sessionRef.current) {
      return null;
    }

    const { data, error } = await supabase.auth.getSession();
    if (error) {
      return sessionRef.current?.access_token ?? null;
    }

    const activeSession = data.session;
    if (activeSession && activeSession.access_token !== sessionRef.current?.access_token) {
      sessionRef.current = activeSession;
      setSession(activeSession);
      setUser(activeSession.user ?? null);
    }

    return activeSession?.access_token ?? null;
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      loading,
      authError,
      isOfflineSession,
      needsReauth,
      signInWithGoogle,
      signOut,
      getAccessToken,
      dismissReauthPrompt,
    }),
    [
      user,
      session,
      loading,
      authError,
      isOfflineSession,
      needsReauth,
      signInWithGoogle,
      signOut,
      getAccessToken,
      dismissReauthPrompt,
    ],
  );

  const isAuthenticated = Boolean(user && (session || isOfflineSession));

  let renderedContent = children;
  if (gateUnauthenticated) {
    if (loading) {
      renderedContent = <AuthLoadingScreen />;
    } else if (!isAuthenticated) {
      renderedContent = (
        <GoogleLoginGate
          errorMessage={authError}
          isSigningIn={isSigningIn}
          onSignIn={signInWithGoogle}
        />
      );
    }
  }

  return <AuthContext.Provider value={contextValue}>{renderedContent}</AuthContext.Provider>;
}

/**
 * Explicit auth gate wrapper for apps that mount `<AuthProvider gateUnauthenticated={false}>`.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { user, session, loading, authError, isOfflineSession, signInWithGoogle } = useAuth();
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    if (authError || user) {
      setIsSigningIn(false);
    }
  }, [authError, user]);

  const resetSigningIn = useCallback(() => {
    setIsSigningIn(false);
  }, []);
  useResetOnBfcacheRestore(resetSigningIn);

  const handleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    await signInWithGoogle();
  }, [signInWithGoogle]);

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (!user || (!session && !isOfflineSession)) {
    return (
      <GoogleLoginGate
        errorMessage={authError}
        isSigningIn={isSigningIn}
        onSignIn={handleSignIn}
      />
    );
  }

  return <>{children}</>;
}

/**
 * Returns the active Supabase Auth user, session, loading status,
 * Google OAuth helpers, and `getAccessToken()` for `/api/playlist` requests.
 */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
