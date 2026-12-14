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

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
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
    <div className="min-h-screen bg-[#0B0B0C] text-[#F3F0F2] flex items-center justify-center p-6 font-sans antialiased">
      <div className="w-full max-w-sm bg-[#121214] border border-[#242428] rounded-lg p-6 flex flex-col gap-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-md bg-[#1A1A1E] border border-[#242428] flex items-center justify-center shrink-0">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="#FACC15"
              aria-hidden="true"
            >
              <path d="M8 5.14v13.72L19 12 8 5.14z" />
            </svg>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-[15px] font-semibold leading-5 text-[#F3F0F2]">
              consiNcode
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.6px] text-[#929093] mt-0.5">
              Playlist Learning Tracker
            </span>
          </div>
        </div>

        <div className="border-t border-[#242428] pt-5 flex flex-col gap-1.5">
          <h1 className="text-[18px] font-semibold leading-6 tracking-[-0.15px] text-[#F3F0F2]">
            Sign in to your study workspace
          </h1>
          <p className="text-[13px] leading-[18px] text-[#929093]">
            Sync YouTube playlists, video checkpoints, study plans, and learning streaks.
          </p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="bg-[#1A1A1E] border border-[#DE3730] rounded-md px-3 py-2.5 text-[13px] leading-[18px] text-[#F3F0F2]"
          >
            {errorMessage}
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => void onSignIn()}
          disabled={isSigningIn || !isSupabaseConfigured}
          className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-md border border-[#FACC15] bg-[#FACC15] text-[#0B0B0C] text-[13px] font-semibold leading-[18px] transition-opacity duration-100 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-[#121214]"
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

        <p className="text-[12px] leading-4 text-[#929093] text-center border-t border-[#242428] pt-4">
          Private per-account progress · Supabase Auth
        </p>
      </div>
    </div>
  );
}

function AuthLoadingScreen() {
  return (
    <div className="min-h-screen bg-[#0B0B0C] text-[#F3F0F2] flex items-center justify-center p-6 font-sans antialiased">
      <div className="w-full max-w-sm bg-[#121214] border border-[#242428] rounded-lg px-5 py-4 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="w-2.5 h-2.5 rounded-full bg-[#FACC15] shrink-0"
        />
        <span className="text-[13px] font-medium text-[#929093]">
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

export function AuthProvider({
  children,
  gateUnauthenticated = true,
}: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(SUPABASE_CONFIG_ERROR);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);

  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const resetSigningIn = useCallback(() => {
    setIsSigningIn(false);
  }, []);
  useResetOnBfcacheRestore(resetSigningIn);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!isMounted) return;
      sessionRef.current = nextSession;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession) {
        setAuthError(null);
        consumeOAuthReturnPath();
      }
      setLoading(false);
    });

    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!isMounted) return;

        if (error) {
          setAuthError(error.message);
          setSession(null);
          setUser(null);
        } else {
          const initialSession = data.session;
          sessionRef.current = initialSession;
          setSession(initialSession);
          setUser(initialSession?.user ?? null);

          if (initialSession) {
            consumeOAuthReturnPath();
          } else {
            const urlError = extractUrlAuthError();
            if (urlError) {
              setAuthError(urlError);
            }
          }
        }
      } catch (err) {
        if (!isMounted) return;
        setAuthError(err instanceof Error ? err.message : 'Failed to load authentication session.');
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    })();

    return () => {
      isMounted = false;
      subscription.unsubscribe();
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

  const signOut = useCallback(async () => {
    if (!isSupabaseConfigured) {
      return;
    }

    setAuthError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(error.message);
      return;
    }

    sessionRef.current = null;
    setSession(null);
    setUser(null);
  }, []);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!isSupabaseConfigured) {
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
      signInWithGoogle,
      signOut,
      getAccessToken,
    }),
    [user, session, loading, authError, signInWithGoogle, signOut, getAccessToken],
  );

  let renderedContent = children;
  if (gateUnauthenticated) {
    if (loading) {
      renderedContent = <AuthLoadingScreen />;
    } else if (!session || !user) {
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
  const { user, session, loading, authError, signInWithGoogle } = useAuth();
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    if (authError) {
      setIsSigningIn(false);
    }
  }, [authError]);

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

  if (!session || !user) {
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
