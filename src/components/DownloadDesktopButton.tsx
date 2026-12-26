export const DESKTOP_APP_URL =
  'https://huggingface.co/datasets/anshckool/consiNcode-setup/resolve/main/consiNcode%20Setup%201.0.0.exe?download=true';

function isRunningInDesktopOrStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('electron')) {
    return true;
  }

  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
  }

  return false;
}

function DownloadIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

export function DownloadDesktopButton({
  variant = 'sidebar',
}: {
  variant?: 'sidebar' | 'auth';
}) {
  if (isRunningInDesktopOrStandalone()) {
    return null;
  }

  if (variant === 'auth') {
    return (
      <div className="flex flex-col items-center gap-1.5 w-full">
        <a
          href={DESKTOP_APP_URL}
          download="consiNcode-Setup.exe"
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-bp-surface text-bp-ink bp-btn font-mono text-mono-sm font-semibold uppercase tracking-wide hover:text-bp-blue"
        >
          <DownloadIcon />
          <span>Download Desktop App</span>
        </a>
        <span className="font-mono text-[11px] text-bp-muted tabular-nums">
          Windows (.exe) • 117 MB
        </span>
      </div>
    );
  }

  return (
    <a
      href={DESKTOP_APP_URL}
      download="consiNcode-Setup.exe"
      title="Download Windows desktop app (.exe)"
      className="hidden lg:inline-flex items-center justify-center gap-1.5 px-gutter-md py-gutter-xs bg-bp-surface text-bp-ink bp-btn font-mono text-mono-sm font-semibold uppercase whitespace-nowrap hover:text-bp-blue"
    >
      <DownloadIcon />
      <span>Desktop App</span>
    </a>
  );
}
