const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PORT = 47832;
const DEFAULT_HOST = '127.0.0.1';
const UPSTREAM_PLAYLIST_API = 'https://consincode.pages.dev/api/playlist';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function renderAuthCallbackHtml(hasError, errorMessage) {
  const title = hasError ? 'Sign-in could not be completed' : 'Sign-in complete';
  const bodyText = hasError
    ? `Sign-in failed (${String(errorMessage || 'unknown error').replace(/[<>&"]/g, '')}). You can close this tab and try again in consiNcode.`
    : 'Sign-in complete — you can close this tab.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — consiNcode</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #090b10;
      color: #e6edf7;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      max-width: 440px;
      padding: 28px 32px;
      border: 1px solid #243044;
      background: #0f141e;
      border-radius: 10px;
      text-align: center;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 18px;
      font-weight: 600;
    }
    p {
      margin: 0;
      font-size: 14px;
      color: #9fb0c7;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${bodyText}</p>
  </div>
</body>
</html>`;
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function handlePlaylistProxy(req, res, upstreamUrl) {
  try {
    const bodyBuffer = await readRequestBody(req);
    const forwardHeaders = {};

    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lower = key.toLowerCase();
      if (
        lower === 'host' ||
        lower === 'connection' ||
        lower === 'content-length' ||
        lower === 'transfer-encoding' ||
        lower === 'accept-encoding'
      ) {
        continue;
      }
      forwardHeaders[key] = Array.isArray(value) ? value.join(', ') : value;
    }

    const upstreamRes = await fetch(upstreamUrl, {
      method: 'POST',
      headers: forwardHeaders,
      body: bodyBuffer.length > 0 ? bodyBuffer : undefined,
    });

    const responseBuffer = Buffer.from(await upstreamRes.arrayBuffer());
    const contentType = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';

    res.writeHead(upstreamRes.status, {
      'Content-Type': contentType,
      'Content-Length': responseBuffer.length,
      'Cache-Control': 'no-store',
    });
    res.end(responseBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, 502, {
      error: `Failed to reach upstream playlist service: ${message}`,
    });
  }
}

function serveStaticFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
  });
  fs.createReadStream(filePath).pipe(res);
}

function handleStaticRequest(req, res, distDir, pathname) {
  const resolvedDist = path.resolve(distDir);
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const candidate = path.resolve(resolvedDist, relativePath || 'index.html');

  const isInsideDist =
    candidate === resolvedDist || candidate.startsWith(resolvedDist + path.sep);

  if (!isInsideDist) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveStaticFile(res, candidate);
    return;
  }

  const indexPath = path.join(resolvedDist, 'index.html');
  if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
    serveStaticFile(res, indexPath);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found: dist/index.html is missing. Run npm run build first.');
}

/**
 * Starts the local HTTP server bound strictly to 127.0.0.1.
 * Serves dist/ static assets, proxies POST /api/playlist, and handles GET /auth/callback.
 */
function startLocalServer(options = {}) {
  const port = options.port ?? DEFAULT_PORT;
  const host = DEFAULT_HOST;
  const distDir = options.distDir || path.resolve(__dirname, '..', 'dist');
  const upstreamPlaylistUrl = options.upstreamPlaylistUrl || UPSTREAM_PLAYLIST_API;
  const onAuthCallback = typeof options.onAuthCallback === 'function' ? options.onAuthCallback : null;

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://${host}:${port}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const { pathname, searchParams } = parsedUrl;

    if (method === 'GET' && pathname === '/auth/callback') {
      const code = searchParams.get('code');
      const error = searchParams.get('error');
      const errorDescription = searchParams.get('error_description');

      if (onAuthCallback) {
        try {
          onAuthCallback({
            code: code || null,
            error: error || null,
            errorDescription: errorDescription || null,
          });
        } catch (callbackErr) {
          console.error('[electron/server] onAuthCallback error:', callbackErr);
        }
      }

      const html = renderAuthCallbackHtml(Boolean(error && !code), errorDescription || error);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html),
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    if (method === 'POST' && pathname === '/api/playlist') {
      await handlePlaylistProxy(req, res, upstreamPlaylistUrl);
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      handleStaticRequest(req, res, distDir, pathname);
      return;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  });

  return new Promise((resolve, reject) => {
    const onError = (err) => {
      if (err && err.code === 'EADDRINUSE') {
        reject(
          new Error(
            `Local server port ${port} on ${host} is already in use. Close any other consiNcode instance or free port ${port} and retry.`,
          ),
        );
        return;
      }
      reject(err);
    };

    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      resolve({
        server,
        host,
        port,
        origin: `http://${host}:${port}`,
        close: () =>
          new Promise((resClose, rejClose) => {
            server.close((closeErr) => {
              if (closeErr) rejClose(closeErr);
              else resClose();
            });
          }),
      });
    });
  });
}

module.exports = {
  DEFAULT_PORT,
  DEFAULT_HOST,
  startLocalServer,
};
