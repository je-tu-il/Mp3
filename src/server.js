const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { exec } = require('node:child_process');
const NodeID3 = require('node-id3');
const { processDirectory, DEFAULT_RULES } = require('./processor');

const publicDirectory = path.join(__dirname, '..', 'public');
const port = Number(process.env.PORT || 3030);

async function sendFile(response, fileName, contentType) {
  try {
    const content = await fsp.readFile(path.join(publicDirectory, fileName));
    response.writeHead(200, { 'Content-Type': contentType });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end('Not found');
  }
}

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

const server = http.createServer(async (request, response) => {
  const parsedUrl = new URL(request.url, `http://localhost:${port}`);

  // CORS headers pour flexibilité locale
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    return response.end();
  }

  // API : Lister les fichiers d'un dossier avec leurs sous-dossiers et métadonnées
  if (request.method === 'GET' && parsedUrl.pathname === '/api/list') {
    const folder = parsedUrl.searchParams.get('folder');
    if (!folder) return json(response, 400, { error: 'Paramètre folder manquant' });

    try {
      const tracks = [];
      const subfolders = new Set();

      async function scanRecursive(dir, relPath = '') {
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const currentRel = relPath ? path.join(relPath, entry.name) : entry.name;
          if (entry.isDirectory()) {
            subfolders.add(currentRel);
            await scanRecursive(fullPath, currentRel);
          } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')) {
            try {
              const stats = await fsp.stat(fullPath);
              let tags = {};
              try {
                tags = NodeID3.read(fullPath) || {};
              } catch (_) {}

              tracks.push({
                id: tracks.length + 1,
                filename: entry.name,
                fullPath,
                relFolder: relPath || '.',
                title: tags.title || entry.name.replace(/\.mp3$/i, ''),
                artist: tags.artist || '',
                album: tags.album || '',
                track: tags.trackNumber || '',
                genre: tags.genre || '',
                year: tags.year || '',
                size: stats.size,
                cover: tags.image && tags.image.imageBuffer
                  ? `data:${tags.image.mime || 'image/jpeg'};base64,${tags.image.imageBuffer.toString('base64')}`
                  : '/default-cover.svg'
              });
            } catch (_) {}
          }
        }
      }

      await scanRecursive(folder);
      return json(response, 200, {
        folder,
        subfolders: Array.from(subfolders).sort(),
        tracks
      });
    } catch (err) {
      return json(response, 200, { folder, subfolders: [], tracks: [] });
    }
  }

  // API : Streaming audio avec support HTTP Range (Lecture & Scrubbing fluide)
  if (request.method === 'GET' && parsedUrl.pathname === '/api/stream') {
    const filePath = parsedUrl.searchParams.get('file');
    if (!filePath || !fs.existsSync(filePath)) {
      response.writeHead(404);
      return response.end('Fichier audio introuvable.');
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const range = request.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const partialStart = parts[0];
      const partialEnd = parts[1];

      const start = parseInt(partialStart, 10);
      const end = partialEnd ? parseInt(partialEnd, 10) : total - 1;
      const chunkSize = (end - start) + 1;

      const fileStream = fs.createReadStream(filePath, { start, end });
      response.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': 'audio/mpeg'
      });
      return fileStream.pipe(response);
    } else {
      response.writeHead(200, {
        'Content-Length': total,
        'Content-Type': 'audio/mpeg'
      });
      return fs.createReadStream(filePath).pipe(response);
    }
  }

  // API : Sauvegarde des métadonnées ID3
  if (request.method === 'POST' && parsedUrl.pathname === '/api/save-tags') {
    try {
      const payload = JSON.parse(await readBody(request));
      const { fullPath, tags } = payload;
      if (!fullPath || !fs.existsSync(fullPath)) {
        return json(response, 400, { error: 'Fichier cible introuvable.' });
      }

      const id3Tags = {
        title: tags.title,
        artist: tags.artist,
        album: tags.album,
        trackNumber: tags.track,
        genre: tags.genre,
        year: tags.year
      };

      const success = NodeID3.update(id3Tags, fullPath);
      return json(response, 200, { success: Boolean(success) });
    } catch (err) {
      return json(response, 500, { error: err.message });
    }
  }

  // API : Traitement par lot
  if (request.method === 'POST' && parsedUrl.pathname === '/api/process') {
    try {
      const payload = JSON.parse(await readBody(request));
      if (!payload.folder || typeof payload.folder !== 'string') return json(response, 400, { error: 'Dossier manquant.' });
      const result = await processDirectory(payload.folder, {
        rename: payload.rename || DEFAULT_RULES.rename,
        genre: payload.genre ?? DEFAULT_RULES.genre,
        removeYear: payload.removeYear ?? DEFAULT_RULES.removeYear
      });
      return json(response, 200, result);
    } catch (error) {
      return json(response, 400, { error: error.message });
    }
  }

  // Fichiers statiques
  if (request.method === 'GET' && parsedUrl.pathname === '/') return sendFile(response, 'index.html', 'text/html; charset=utf-8');
  if (request.method === 'GET' && parsedUrl.pathname === '/app.js') return sendFile(response, 'app.js', 'text/javascript; charset=utf-8');
  if (request.method === 'GET' && parsedUrl.pathname === '/styles.css') return sendFile(response, 'styles.css', 'text/css; charset=utf-8');
  if (request.method === 'GET' && parsedUrl.pathname === '/default-cover.svg') return sendFile(response, 'default-cover.svg', 'image/svg+xml');

  response.writeHead(404);
  response.end('Not found');
});

server.listen(port, () => {
  console.log(`MP3 Automatic Studio: http://localhost:${port}`);
  if (process.platform === 'win32') {
    exec(`start http://localhost:${port}`);
  }
});
