import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const stillPath = path.resolve(here, '../media/stills/mixkit-42444.jpg');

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
  return {
    plugins: [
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
          server.middlewares.use('/media/still.jpg', (req, res) => {
            serveFile(res, stillPath, 'image/jpeg', req);
          });
        },
      },
    ],
    server: { fs: { allow: [here, path.resolve(here, '..')] } },
  };
});
