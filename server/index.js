import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { router, VERSION, warmup } from './api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', true);
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data: blob: https://s4.anilist.co https://img.anili.st https://static.tvmaze.com https://upload.wikimedia.org https://thumb.wikimedia.org; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
  });
  next();
});

app.use('/api', router);
app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    setHeaders(res, file) {
      res.set('Cache-Control', file.endsWith('.html') ? 'no-cache' : 'public, max-age=3600');
    },
  }),
);
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

const server = app.listen(PORT, () => {
  console.log(`Chrono ${VERSION} écoute sur le port ${PORT}`);
  // Préchauffe les caches les plus lents, sans bloquer le démarrage.
  if (process.env.CHRONO_WARMUP !== '0') {
    setTimeout(() => warmup().catch(() => {}), 500);
    setInterval(() => warmup().catch(() => {}), 25 * 60 * 1000).unref();
  }
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
