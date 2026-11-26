const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { exec, spawn } = require('node:child_process');
const { processDirectory, DEFAULT_RULES, safeFileName, uniqueTarget } = require('./processor');
const { readMp3Metadata, readMp3Cover, updateMp3Tags } = require('./id3-tools');

const publicDirectory = path.join(__dirname, '..', 'public');
const DEFAULT_PORT = Number(process.env.PORT || 3030);
let activePickerPromise = null;

function normalizeRelFolder(relPath) {
  if (!relPath) return '.';
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return normalized || '.';
}

function buildCoverUrl(fullPath, meta, bust) {
  if (!meta || !meta.hasCover) return '/default-cover.svg';
  const version = bust ? `${meta.mtimeMs}-${meta.size}-${bust}` : `${meta.mtimeMs}-${meta.size}`;
  return `/api/cover?file=${encodeURIComponent(fullPath)}&v=${encodeURIComponent(version)}`;
}

async function sendFile(response, fileName, contentType) {
  try {
    const content = await fsp.readFile(path.join(publicDirectory, fileName));
    response.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end('Not found');
  }
}

function json(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  response.end(JSON.stringify(payload));
}

function readBody(request, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    request.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error('Requete trop volumineuse.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function buildNativePickerPsScript() {
  return `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$code = @'
using System;
using System.Runtime.InteropServices;

public static class NativeFolderPicker {
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialog {}

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
        void SetFileTypeIndex(uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise(IntPtr pfde, out uint pdwCookie);
        void Unadvise(uint dwCookie);
        void SetOptions(uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
        void AddPlace(IShellItem psi, int alignment);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        void Close(int hr);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr pFilter);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem {
        void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem ppsi);
        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
        void Compare(IShellItem psi, uint hint, out int piOrder);
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    public static string Pick(string title) {
        var dlg = (IFileDialog)new FileOpenDialog();
        uint opts;
        dlg.GetOptions(out opts);
        dlg.SetOptions(opts | 0x20 | 0x40);
        if (!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
        int hr = dlg.Show(GetForegroundWindow());
        if (hr != 0) return null;
        IShellItem item;
        dlg.GetResult(out item);
        string path;
        item.GetDisplayName(0x80058000, out path);
        return path;
    }
}
'@
try {
    Add-Type -TypeDefinition $code -ErrorAction Stop
    $selected = [NativeFolderPicker]::Pick("Choisir un dossier contenant vos MP3")
    if ($selected) { Write-Output $selected }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    $form = New-Object System.Windows.Forms.Form
    $form.TopMost = $true
    $form.StartPosition = 'Manual'
    $form.Location = New-Object System.Drawing.Point(-32000, -32000)
    $form.Size = New-Object System.Drawing.Size(1, 1)
    $form.Show()
    $form.Activate()
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = "Choisir un dossier contenant vos MP3"
    if ($dialog.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {
        Write-Output $dialog.SelectedPath
    }
    $form.Dispose()
}
`;
}

function pickNativeWindowsFolder() {
  if (process.platform !== 'win32' || process.env.DISABLE_NATIVE_PICKER === '1') {
    return Promise.resolve({ supported: false, cancelled: false, folder: null });
  }
  if (activePickerPromise) {
    return activePickerPromise;
  }

  activePickerPromise = new Promise((resolve) => {
    const encoded = Buffer.from(buildNativePickerPsScript(), 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', encoded], {
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', () => {
      activePickerPromise = null;
      resolve({ supported: false, cancelled: false, folder: null });
    });
    child.on('close', (code) => {
      activePickerPromise = null;
      const picked = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '';
      if (picked) {
        resolve({ supported: true, cancelled: false, folder: picked });
      } else if (code !== 0 && stderr) {
        resolve({ supported: false, cancelled: false, folder: null, error: stderr.trim() });
      } else {
        resolve({ supported: true, cancelled: true, folder: null });
      }
    });
  });

  return activePickerPromise;
}

async function scanDirectoryTracks(folder) {
  const resolvedRoot = path.resolve(folder);
  const rootStat = await fsp.stat(resolvedRoot);
  if (!rootStat.isDirectory()) {
    throw new Error('Le chemin specifie n est pas un dossier.');
  }

  const tracks = [];
  const subfolders = new Set();

  async function scanRecursive(dir, relPath = '') {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const currentRel = normalizeRelFolder(relPath ? `${relPath}/${entry.name}` : entry.name);
      if (entry.isDirectory()) {
        subfolders.add(currentRel);
        await scanRecursive(fullPath, currentRel);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')) {
        try {
          const meta = await readMp3Metadata(fullPath);
          const normRelFolder = normalizeRelFolder(relPath);
          tracks.push({
            id: tracks.length + 1,
            filename: entry.name,
            fullPath,
            relFolder: normRelFolder,
            title: meta.title || entry.name.replace(/\.mp3$/i, ''),
            artist: meta.artist || '',
            album: meta.album || '',
            track: meta.track || '',
            genre: meta.genre || '',
            year: meta.year || '',
            size: meta.size,
            mtimeMs: meta.mtimeMs,
            hasCover: meta.hasCover,
            coverMime: meta.coverMime,
            coverHash: meta.coverHash,
            cover: buildCoverUrl(fullPath, meta)
          });
        } catch (_) {}
      }
    }
  }

  await scanRecursive(resolvedRoot);
  return {
    folder: resolvedRoot,
    subfolders: Array.from(subfolders).sort(),
    tracks
  };
}

function parseRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0].trim();
  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) return { invalid: true };

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  let start;
  let end;
  if (startStr === '') {
    const suffixLength = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr === '' ? totalSize - 1 : Number.parseInt(endStr, 10);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
    return { invalid: true };
  }
  end = Math.min(end, totalSize - 1);
  return { invalid: false, start, end };
}

function formatRenamePattern(pattern, meta, fallbackName) {
  const trackStr = String(meta.track || '').trim();
  const paddedTrack = trackStr && /^\d+$/.test(trackStr) ? trackStr.padStart(2, '0') : trackStr;
  const values = {
    title: meta.title || fallbackName || 'Sans titre',
    titre: meta.title || fallbackName || 'Sans titre',
    artist: meta.artist || 'Artiste inconnu',
    artiste: meta.artist || 'Artiste inconnu',
    album: meta.album || 'Sans album',
    track: paddedTrack || '00',
    piste: paddedTrack || '00',
    year: meta.year || '',
    annee: meta.year || ''
  };

  let out = String(pattern || '{Track} - {Artist} - {Title}');
  out = out.replace(/\{([a-z]+)\}/gi, (_, key) => values[key.toLowerCase()] ?? '');
  out = out.replace(/%([a-z]+)%/gi, (_, key) => values[key.toLowerCase()] ?? '');
  return safeFileName(out) || fallbackName || 'piste';
}

function createAppServer() {
  return http.createServer(async (request, response) => {
    const host = request.headers.host || `localhost:${DEFAULT_PORT}`;
    const parsedUrl = new URL(request.url, `http://${host}`);

    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      return response.end();
    }

    // API : Sélecteur natif de dossier Windows
    if (request.method === 'GET' && parsedUrl.pathname === '/api/pick-folder') {
      const result = await pickNativeWindowsFolder();
      return json(response, 200, result);
    }

    // API : Lister les fichiers d'un dossier avec sous-dossiers et métadonnées
    if (request.method === 'GET' && parsedUrl.pathname === '/api/list') {
      const folder = parsedUrl.searchParams.get('folder');
      if (!folder) return json(response, 400, { error: 'Paramètre folder manquant.' });

      try {
        const result = await scanDirectoryTracks(folder);
        return json(response, 200, result);
      } catch (err) {
        return json(response, 404, { error: `Dossier introuvable ou inaccessible : ${err.message}` });
      }
    }

    // API : Extraire et servir la pochette embarquée d'un MP3 (sans cache obsolète)
    if (request.method === 'GET' && parsedUrl.pathname === '/api/cover') {
      const filePath = parsedUrl.searchParams.get('file');
      if (!filePath) return json(response, 400, { error: 'Paramètre file manquant.' });

      try {
        const stat = await fsp.stat(filePath);
        if (!stat.isFile()) return json(response, 404, { error: 'Fichier introuvable.' });
        const cover = await readMp3Cover(filePath);
        if (!cover || !cover.data || cover.data.length === 0) {
          return json(response, 404, { error: 'Aucune pochette intégrée.' });
        }

        response.writeHead(200, {
          'Content-Type': cover.mime || 'image/jpeg',
          'Content-Length': cover.data.length,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Pragma': 'no-cache'
        });
        return response.end(Buffer.from(cover.data));
      } catch {
        return json(response, 404, { error: 'Fichier ou pochette introuvable.' });
      }
    }

    // API : Streaming audio avec support HTTP Range
    if (request.method === 'GET' && parsedUrl.pathname === '/api/stream') {
      const filePath = parsedUrl.searchParams.get('file');
      if (!filePath) {
        response.writeHead(400);
        return response.end('Paramètre file manquant.');
      }

      let stat;
      try {
        stat = await fsp.stat(filePath);
        if (!stat.isFile()) throw new Error('Not a file');
      } catch {
        response.writeHead(404);
        return response.end('Fichier audio introuvable.');
      }

      const total = stat.size;
      const rangeHeader = request.headers.range;

      if (rangeHeader) {
        const parsedRange = parseRangeHeader(rangeHeader, total);
        if (parsedRange && parsedRange.invalid) {
          response.writeHead(416, {
            'Content-Range': `bytes */${total}`,
            'Accept-Ranges': 'bytes'
          });
          return response.end();
        }
        if (parsedRange) {
          const { start, end } = parsedRange;
          const chunkSize = end - start + 1;
          response.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
            'Content-Type': 'audio/mpeg',
            'Cache-Control': 'no-store'
          });
          const stream = fs.createReadStream(filePath, { start, end });
          stream.on('error', () => {
            if (!response.headersSent) response.writeHead(500);
            response.end();
          });
          return stream.pipe(response);
        }
      }

      response.writeHead(200, {
        'Accept-Ranges': 'bytes',
        'Content-Length': total,
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store'
      });
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!response.headersSent) response.writeHead(500);
        response.end();
      });
      return stream.pipe(response);
    }

    // API : Sauvegarde des métadonnées ID3 et pochette
    if (request.method === 'POST' && parsedUrl.pathname === '/api/save-tags') {
      try {
        const payload = JSON.parse(await readBody(request));
        const { fullPath, tags = {}, coverAction, coverDataUrl } = payload;
        if (!fullPath) {
          return json(response, 400, { error: 'Chemin de fichier manquant.' });
        }
        try {
          const stat = await fsp.stat(fullPath);
          if (!stat.isFile()) throw new Error('Not a file');
        } catch {
          return json(response, 404, { error: 'Fichier cible introuvable.' });
        }

        const updates = {};
        if (tags.title !== undefined) updates.title = tags.title;
        if (tags.artist !== undefined) updates.artist = tags.artist;
        if (tags.album !== undefined) updates.album = tags.album;
        if (tags.track !== undefined) updates.track = tags.track;
        if (tags.genre !== undefined) updates.genre = tags.genre;
        if (tags.year !== undefined) updates.year = tags.year;

        const effectiveCoverAction = coverAction || tags.coverAction || 'keep';
        const effectiveCoverDataUrl = coverDataUrl || tags.coverDataUrl;
        updates.coverAction = effectiveCoverAction;
        if (effectiveCoverAction === 'set' && effectiveCoverDataUrl) {
          updates.coverDataUrl = effectiveCoverDataUrl;
        }

        const updatedMeta = await updateMp3Tags(fullPath, updates);
        const bust = Date.now();
        return json(response, 200, {
          success: true,
          track: {
            fullPath,
            filename: path.basename(fullPath),
            title: updatedMeta.title || path.basename(fullPath).replace(/\.mp3$/i, ''),
            artist: updatedMeta.artist || '',
            album: updatedMeta.album || '',
            track: updatedMeta.track || '',
            genre: updatedMeta.genre || '',
            year: updatedMeta.year || '',
            size: updatedMeta.size,
            mtimeMs: updatedMeta.mtimeMs,
            hasCover: updatedMeta.hasCover,
            coverMime: updatedMeta.coverMime,
            coverHash: updatedMeta.coverHash,
            cover: buildCoverUrl(fullPath, updatedMeta, bust)
          }
        });
      } catch (err) {
        return json(response, 400, { error: err.message });
      }
    }

    // API : Renommage de masse
    if (request.method === 'POST' && parsedUrl.pathname === '/api/rename') {
      try {
        const payload = JSON.parse(await readBody(request));
        const files = Array.isArray(payload.files) ? payload.files : [];
        const pattern = payload.pattern || '{Track} - {Artist} - {Title}';
        const conflictRule = payload.conflictRule || 'suffix';

        if (files.length === 0) {
          return json(response, 400, { error: 'Aucun fichier specifie pour le renommage.' });
        }

        const results = [];
        for (const filePath of files) {
          try {
            const meta = await readMp3Metadata(filePath);
            const fallbackStem = path.basename(filePath, path.extname(filePath));
            const newStem = formatRenamePattern(pattern, meta, fallbackStem);
            const desiredPath = path.join(path.dirname(filePath), `${newStem}.mp3`);

            if (filePath.toLowerCase() === desiredPath.toLowerCase()) {
              if (filePath !== desiredPath) await fsp.rename(filePath, desiredPath);
              results.push({ source: filePath, target: desiredPath, status: 'ok' });
              continue;
            }

            let targetExists = false;
            try {
              await fsp.access(desiredPath);
              targetExists = true;
            } catch {
              targetExists = false;
            }

            if (targetExists && conflictRule === 'ignore') {
              results.push({ source: filePath, target: filePath, status: 'skipped', reason: 'Conflit ignore' });
              continue;
            }

            const finalPath = targetExists ? await uniqueTarget(filePath, desiredPath) : desiredPath;
            await fsp.rename(filePath, finalPath);
            results.push({ source: filePath, target: finalPath, status: 'ok' });
          } catch (err) {
            results.push({ source: filePath, status: 'error', error: err.message });
          }
        }

        return json(response, 200, {
          total: files.length,
          succeeded: results.filter((r) => r.status === 'ok').length,
          skipped: results.filter((r) => r.status === 'skipped').length,
          failed: results.filter((r) => r.status === 'error').length,
          results
        });
      } catch (err) {
        return json(response, 400, { error: err.message });
      }
    }

    // API : Organisation automatique en dossiers
    if (request.method === 'POST' && parsedUrl.pathname === '/api/organize') {
      try {
        const payload = JSON.parse(await readBody(request));
        const rootFolder = payload.folder;
        const files = Array.isArray(payload.files) ? payload.files : [];
        const mode = payload.mode || 'artist-album';

        if (!rootFolder || files.length === 0) {
          return json(response, 400, { error: 'Dossier racine ou fichiers manquants.' });
        }

        const resolvedRoot = path.resolve(rootFolder);
        const results = [];

        for (const filePath of files) {
          try {
            const meta = await readMp3Metadata(filePath);
            const artist = safeFileName(meta.artist || 'Artiste inconnu') || 'Artiste inconnu';
            const album = safeFileName(meta.album || 'Sans album') || 'Sans album';
            const genre = safeFileName(meta.genre || 'Genre inconnu') || 'Genre inconnu';
            const year = safeFileName(meta.year || 'Annee inconnue') || 'Annee inconnue';

            let targetDir;
            if (mode === 'genre-artist') {
              targetDir = path.join(resolvedRoot, genre, artist);
            } else if (mode === 'year-album') {
              targetDir = path.join(resolvedRoot, year, album);
            } else {
              targetDir = path.join(resolvedRoot, artist, album);
            }

            await fsp.mkdir(targetDir, { recursive: true });
            const desiredPath = path.join(targetDir, path.basename(filePath));
            const finalPath = await uniqueTarget(filePath, desiredPath);
            if (finalPath !== filePath) {
              await fsp.rename(filePath, finalPath);
            }
            results.push({ source: filePath, target: finalPath, status: 'ok' });
          } catch (err) {
            results.push({ source: filePath, status: 'error', error: err.message });
          }
        }

        return json(response, 200, {
          total: files.length,
          succeeded: results.filter((r) => r.status === 'ok').length,
          failed: results.filter((r) => r.status === 'error').length,
          results
        });
      } catch (err) {
        return json(response, 400, { error: err.message });
      }
    }

    // API : Traitement par lot (CLI / Legacy)
    if (request.method === 'POST' && parsedUrl.pathname === '/api/process') {
      try {
        const payload = JSON.parse(await readBody(request));
        if (!payload.folder || typeof payload.folder !== 'string') {
          return json(response, 400, { error: 'Dossier manquant.' });
        }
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
    if (request.method === 'GET' && parsedUrl.pathname === '/id3-core.js') return sendFile(response, 'id3-core.js', 'text/javascript; charset=utf-8');
    if (request.method === 'GET' && parsedUrl.pathname === '/app.js') return sendFile(response, 'app.js', 'text/javascript; charset=utf-8');
    if (request.method === 'GET' && parsedUrl.pathname === '/app-icon.png') return sendFile(response, 'app-icon.png', 'image/png');
    if (request.method === 'GET' && parsedUrl.pathname === '/styles.css') return sendFile(response, 'styles.css', 'text/css; charset=utf-8');
    if (request.method === 'GET' && parsedUrl.pathname === '/default-cover.svg') return sendFile(response, 'default-cover.svg', 'image/svg+xml');

    response.writeHead(404);
    response.end('Not found');
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(DEFAULT_PORT, () => {
    console.log(`MP3 Automatic Studio: http://localhost:${DEFAULT_PORT}`);
    if (process.platform === 'win32') {
      exec(`start http://localhost:${DEFAULT_PORT}`);
    }
  });
}

module.exports = {
  createAppServer,
  normalizeRelFolder,
  scanDirectoryTracks
};
