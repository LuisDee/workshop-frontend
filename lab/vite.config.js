import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname);
const stillPath = path.resolve(here, '../media/stills/mixkit-42444.jpg');

const git = (c) => execSync(`git ${c}`, { cwd: here }).toString().trim();
const dirty = git('status --porcelain -- .') ? '+' : '';
const d = new Date();
const stamp = `${git('rev-parse --short HEAD')}${dirty} ${d.toISOString().slice(5, 10)} ${d.toTimeString().slice(0, 5)}`;

function serveFile(res, file, type, req) {
  const size = fs.statSync(file).size;
  const range = req.headers.range;
  if (range) {
    const [s, e] = range.replace('bytes=', '').split('-');
    const start = Number(s);
    const end = e ? Number(e) : size - 1;
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': size,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(file).pipe(res);
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, here, '');
  const clip = env.LAB_CLIP_PATH?.replace(/^~/, process.env.HOME);
  const reelDir = env.LAB_REEL_DIR?.replace(/^~/, process.env.HOME);
  const reelTypes = { mp4: 'video/mp4', jpg: 'image/jpeg' };
  return {
    base: './',
    build: {
      rollupOptions: {
        input: Object.fromEntries(
          ['index', 'a', 'b', 'd', 'e1', 'e2', 'e3', 'e4'].map((n) => [
            n,
            path.resolve(here, `${n}.html`),
          ]),
        ),
      },
    },
    plugins: [
      {
        name: 'lab-stamp',
        transformIndexHtml(html, ctx) {
          if (/\/e\d\.html$/.test(ctx.path)) return html;
          const tag = `<span class="stamp">${stamp}</span>`;
          return html.includes('class="rail"')
            ? html.replace(
                /(<a class="rail"[^>]*>)([^<]*)(<\/a>)/,
                `$1$2 ${tag}$3`,
              )
            : html.replace(
                '</body>',
                `<p class="stamp" style="position:fixed;left:6vw;bottom:14px;margin:0;font:600 12px system-ui;color:#f2efe6;opacity:.7">build ${stamp}</p></body>`,
              );
        },
      },
      {
        name: 'lab-media-static',
        apply: 'build',
        closeBundle() {
          if (!reelDir || !fs.existsSync(reelDir))
            throw new Error('LAB_REEL_DIR is not set or does not exist');
          const to = path.resolve(here, 'dist/media/reel');
          fs.mkdirSync(to, { recursive: true });
          for (const f of fs.readdirSync(reelDir))
            if (/\.(mp4|jpg)$/.test(f))
              fs.copyFileSync(path.join(reelDir, f), path.join(to, f));
        },
      },
      {
        name: 'lab-media',
        configureServer(server) {
          server.middlewares.use('/media/clip.mp4', (req, res, next) => {
            if (!clip || !fs.existsSync(clip)) {
              res.statusCode = 404;
              res.end();
              return;
            }
            serveFile(res, clip, 'video/mp4', req);
          });
          server.middlewares.use('/media/reel', (req, res) => {
            const name = path.basename((req.url || '').split('?')[0]);
            const file = reelDir && path.join(reelDir, name);
            if (!file || !fs.existsSync(file)) {
              res.statusCode = 404;
              res.end();
              return;
            }
            serveFile(res, file, reelTypes[name.split('.').pop()], req);
          });
          server.middlewares.use('/media/still.jpg', (req, res) => {
            serveFile(res, stillPath, 'image/jpeg', req);
          });
        },
      },
    ],
    server: { fs: { allow: [here, path.resolve(here, '..')] } },
  };
});
