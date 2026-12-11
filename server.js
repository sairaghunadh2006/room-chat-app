// Custom server: Express + Socket.io + Next.js on a single port.
const http = require('http');
const express = require('express');
const next = require('next');
const { Server } = require('socket.io');
const { registerSocketHandlers } = require('./server/socket');
const rooms = require('./server/rooms');
const media = require('./server/media');

/** RFC 6266 header with an ASCII fallback and the full UTF-8 name. */
function contentDisposition(type, name) {
  if (!name) return type;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOST || 'localhost';
const port = parseInt(process.env.PORT || '3000', 10);

const nextApp = next({ dev, hostname, port });
const handle = nextApp.getRequestHandler();

nextApp
  .prepare()
  .then(() => {
    const app = express();
    app.disable('x-powered-by');
    const httpServer = http.createServer(app);

    const io = new Server(httpServer, {
      maxHttpBufferSize: 16 * 1024,
      // Leave non-Socket.io upgrades (Next's HMR websocket) alone.
      destroyUpgrade: false,
    });
    registerSocketHandlers(io);

    // Lets the landing page validate a code before navigating.
    app.get('/api/rooms/:code', (req, res) => {
      const code = rooms.normalizeCode(req.params.code);
      if (!rooms.isValidCode(code)) return res.status(400).json({ exists: false, error: 'invalid_code' });
      const room = rooms.getRoom(code);
      if (!room) return res.status(404).json({ exists: false });
      res.json({
        exists: true,
        locked: room.locked,
        participants: room.participants.size,
        lifetime: room.lifetime,
        expiresAt: room.expiresAt,
      });
    });

    // Media upload: raw bytes + a one-time ticket issued over the socket to a seated participant.
    app.post(
      '/api/media',
      express.raw({ type: () => true, limit: Math.max(...Object.values(media.mediaLimits)) + 1024 }),
      (req, res) => {
        const result = media.acceptUpload(String(req.query.ticket || ''), req.body);
        if (result.error) return res.status(result.status).json({ error: result.error });
        res.json({ id: result.id });
      },
    );

    // Media download (never for view-once photos). Supports Range so videos can seek.
    app.get('/api/media/:id', (req, res) => {
      const rec = media.get(req.params.id);
      if (!rec || !rec.claimed || rec.viewOnce || !rec.buffer) return res.status(404).end();
      res.set({
        'Content-Type': rec.mime,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'same-origin',
        // Documents always download (never rendered by the browser); named media keep their file name.
        'Content-Disposition': contentDisposition(rec.kind === 'file' ? 'attachment' : 'inline', rec.name),
      });
      // Bytes live in memory only.
      const total = rec.size;
      const send = (start, end) => res.end(rec.buffer.subarray(start, end + 1));
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (range && (range[1] || range[2])) {
        let start = range[1] ? parseInt(range[1], 10) : total - parseInt(range[2], 10);
        let end = range[1] && range[2] ? parseInt(range[2], 10) : total - 1;
        start = Math.max(0, start);
        end = Math.min(end, total - 1);
        if (start > end) return res.status(416).set('Content-Range', `bytes */${total}`).end();
        res.status(206).set('Content-Range', `bytes ${start}-${end}/${total}`);
        return send(start, end);
      }
      send(0, total - 1);
    });

    // Friendly JSON for oversized uploads instead of Express's HTML error page.
    app.use('/api', (err, _req, res, next) => {
      if (!err) return next();
      const tooBig = err.type === 'entity.too.large';
      res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'That file is too large.' : 'Bad request.' });
    });

    app.get('/api/health', (_req, res) => res.json({ ok: true }));

    // Everything else goes to Next.js.
    app.use((req, res) => handle(req, res));

    // Note: Next attaches its own 'upgrade' listener (for /_next/hmr) on the first request and
    // ignores paths it doesn't own, so /socket.io upgrades stay with Socket.io. Don't add another.

    // Hosting platforms (Render, Railway, Heroku, Fly…) set PORT; listen on every interface.
    httpServer.listen(port, () => {
      console.log(`> Room chat ready on http://${hostname}:${port} (${dev ? 'development' : 'production'})`);
    });
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
