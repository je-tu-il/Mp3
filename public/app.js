// MP3 Automatic Studio - Client Application
document.addEventListener('DOMContentLoaded', () => {
  const ID3 = window.ID3Core;

  // --- ÉTAT GLOBAL ---
  let tracks = [];
  let nextUid = 1;
  let importGeneration = 0;

  let selectedUids = new Set();
  let anchorUid = null;
  let focusUid = null;

  let currentFolder = '';
  let currentServerFolder = '';
  let serverSubfolders = [];
  let activeSubfolder = '__all__';
  let sortField = 'filename';
  let sortAsc = true;

  // --- AUDIO PLAYER INTERNE ---
  const audio = new Audio();
  let isSeeking = false;
  let currentPlayingUid = null;
  let currentAudioObjectUrl = null;
  let pickerInFlight = false;

  // --- SÉLECTEURS DU DOM ---
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');

  const btnToggleLogs = document.getElementById('btn-toggle-logs');
  const logsPanel = document.getElementById('logs-panel');
  const logsContent = document.getElementById('logs-content');
  const logCount = document.getElementById('log-count');
  const btnClearLogs = document.getElementById('btn-clear-logs');
  const btnCloseLogs = document.getElementById('btn-close-logs');

  const btnOpenFolder = document.getElementById('btn-open-folder');
  const btnOpenFiles = document.getElementById('btn-open-files');
  const folderInput = document.getElementById('folder-input');
  const fileInput = document.getElementById('file-input');
  const currentFolderPath = document.getElementById('current-folder-path');

  const navbarAudioPlayer = document.getElementById('navbar-audio-player');
  const playerBtnPlay = document.getElementById('player-btn-play');
  const playerTitle = document.getElementById('player-title');
  const playerSeek = document.getElementById('player-seek');
  const playerTimer = document.getElementById('player-timer');

  const folderTreeList = document.getElementById('folder-tree-list');

  const tracksList = document.getElementById('tracks-list');
  const selectionCounter = document.getElementById('selection-counter');
  const btnSelectAll = document.getElementById('btn-select-all');
  const sortSelect = document.getElementById('sort-select');
  const btnSortDir = document.getElementById('btn-sort-dir');
  const filterInput = document.getElementById('filter-input');

  const trackCover = document.getElementById('track-cover');
  const coverMultiBadge = document.getElementById('cover-multi-badge');
  const coverDropTarget = document.getElementById('cover-drop-target');
  const coverFileInput = document.getElementById('cover-file-input');
  const btnChangeCover = document.getElementById('btn-change-cover');
  const btnDeleteCover = document.getElementById('btn-delete-cover');

  const metaFolder = document.getElementById('meta-folder');
  const metaSize = document.getElementById('meta-size');
  const metaCoverStatus = document.getElementById('meta-cover-status');
  const metaStorageMode = document.getElementById('meta-storage-mode');

  const tagTitle = document.getElementById('tag-title');
  const tagArtist = document.getElementById('tag-artist');
  const tagAlbum = document.getElementById('tag-album');
  const tagTrack = document.getElementById('tag-track');
  const tagGenre = document.getElementById('tag-genre');
  const tagYear = document.getElementById('tag-year');
  const metadataForm = document.getElementById('metadata-form');
  const saveFeedback = document.getElementById('save-feedback');
  const btnDownloadModified = document.getElementById('btn-download-modified');
  const editingTargetTitle = document.getElementById('editing-target-title');

  const smartTrackMode = document.getElementById('smart-track-mode');
  const btnApplySmartTrack = document.getElementById('btn-apply-smart-track');

  const dropZone = document.getElementById('drop-zone');

  const renamePattern = document.getElementById('rename-pattern');
  const renamePreviewSample = document.getElementById('rename-preview-sample');
  const chips = document.querySelectorAll('.tag-chips .chip');

  const geminiApiKey = document.getElementById('gemini-api-key');
  const btnSaveKey = document.getElementById('btn-save-key');

  const fieldConfigs = [
    { key: 'title', input: tagTitle, placeholder: 'Titre de la chanson' },
    { key: 'artist', input: tagArtist, placeholder: 'Artiste principal' },
    { key: 'album', input: tagAlbum, placeholder: "Nom de l'album" },
    { key: 'track', input: tagTrack, placeholder: 'Ex: 01' },
    { key: 'genre', input: tagGenre, placeholder: 'Ex: Rock, Pop, Classique' },
    { key: 'year', input: tagYear, placeholder: 'Ex: 2026' }
  ];

  fieldConfigs.forEach(({ input }) => {
    input?.addEventListener('input', () => {
      input.dataset.dirty = 'true';
    });
  });

  if (trackCover) {
    trackCover.addEventListener('error', () => {
      if (!trackCover.getAttribute('src')?.endsWith('/default-cover.svg')) {
        trackCover.src = '/default-cover.svg';
      }
    });
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createSvgIcon(paths, { viewBox = '0 0 24 24', className = '', filled = false } = {}) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    if (filled) {
      svg.setAttribute('fill', 'currentColor');
    } else {
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
    }
    paths.forEach((spec) => {
      const el = document.createElementNS(SVG_NS, spec.tag);
      Object.entries(spec.attrs).forEach(([k, v]) => el.setAttribute(k, v));
      svg.appendChild(el);
    });
    return svg;
  }

  function setPlayerPlayState(isPlaying) {
    if (navbarAudioPlayer) {
      navbarAudioPlayer.classList.toggle('is-playing', isPlaying);
    }
    if (!playerBtnPlay) return;
    playerBtnPlay.innerHTML = '';
    if (isPlaying) {
      playerBtnPlay.setAttribute('aria-label', 'Mettre en pause (Espace)');
      playerBtnPlay.appendChild(createSvgIcon([
        { tag: 'rect', attrs: { x: '6', y: '4', width: '4', height: '16', rx: '1' } },
        { tag: 'rect', attrs: { x: '14', y: '4', width: '4', height: '16', rx: '1' } }
      ], { filled: true }));
    } else {
      playerBtnPlay.setAttribute('aria-label', 'Lecture / Pause (Espace)');
      playerBtnPlay.appendChild(createSvgIcon([
        { tag: 'polygon', attrs: { points: '6,4 20,12 6,20' } }
      ], { filled: true }));
    }
  }

  function createFolderIcon(isOpen = false) {
    if (isOpen) {
      return createSvgIcon([
        { tag: 'path', attrs: { d: 'm6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2' } }
      ], { className: 'tree-icon' });
    }
    return createSvgIcon([
      { tag: 'path', attrs: { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' } }
    ], { className: 'tree-icon' });
  }

  // --- UTILITAIRES ---
  function normalizeRelFolder(rel) {
    if (!rel) return '.';
    const norm = String(rel).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    return norm || '.';
  }

  function formatBytesMo(bytes) {
    return `${((Number(bytes) || 0) / 1024 / 1024).toFixed(2)} Mo`;
  }

  function showSaveStatus(message, level = 'ok') {
    if (!saveFeedback) return;
    saveFeedback.textContent = message;
    saveFeedback.className = `status-message${level === 'ok' ? '' : ' ' + level}`;
    clearTimeout(showSaveStatus._timer);
    showSaveStatus._timer = setTimeout(() => {
      saveFeedback.textContent = '';
      saveFeedback.className = 'status-message';
    }, 3500);
  }

  let countLogs = 0;
  function addLog(msg, type = 'info') {
    countLogs += 1;
    if (logCount) logCount.textContent = String(countLogs);
    if (logsContent) {
      const div = document.createElement('div');
      div.className = `log-entry ${type}`;
      div.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
      logsContent.appendChild(div);
      logsContent.scrollTop = logsContent.scrollHeight;
    }
  }

  function revokeTrackObjectUrl(track) {
    if (track && track.isObjectUrl && track.cover && track.cover.startsWith('blob:')) {
      URL.revokeObjectURL(track.cover);
      track.isObjectUrl = false;
    }
  }

  function clearTracks() {
    tracks.forEach(revokeTrackObjectUrl);
    tracks = [];
    selectedUids.clear();
    anchorUid = null;
    focusUid = null;
    serverSubfolders = [];
  }

  function getTrackByUid(uid) {
    return tracks.find((t) => t.uid === uid) || null;
  }

  function getSelectedTracks() {
    return tracks.filter((t) => selectedUids.has(t.uid));
  }

  // --- LOGS PANEL ---
  btnToggleLogs?.addEventListener('click', () => {
    const isHidden = logsPanel.style.display === 'none';
    logsPanel.style.display = isHidden ? 'block' : 'none';
    btnToggleLogs.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
  });
  btnCloseLogs?.addEventListener('click', () => {
    if (logsPanel) logsPanel.style.display = 'none';
    btnToggleLogs?.setAttribute('aria-expanded', 'false');
  });
  btnClearLogs?.addEventListener('click', () => {
    if (logsContent) logsContent.innerHTML = '';
    countLogs = 0;
    if (logCount) logCount.textContent = '0';
  });

  // --- GESTION DES ONGLETS ---
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabButtons.forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      tabPanes.forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const targetId = btn.getAttribute('data-tab');
      document.getElementById(targetId)?.classList.add('active');
    });
  });

  // --- LECTEUR AUDIO INTÉGRÉ (NAVBAR) ---
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  function playTrack(track) {
    if (!track) return;
    currentPlayingUid = track.uid;

    if (currentAudioObjectUrl) {
      URL.revokeObjectURL(currentAudioObjectUrl);
      currentAudioObjectUrl = null;
    }

    if (track.file) {
      currentAudioObjectUrl = URL.createObjectURL(track.file);
      audio.src = currentAudioObjectUrl;
    } else if (track.fullPath) {
      audio.src = `/api/stream?file=${encodeURIComponent(track.fullPath)}`;
    } else {
      addLog('Impossible de lire la piste : source audio absente.', 'err');
      return;
    }

    playerTitle.textContent = `${track.artist ? track.artist + ' — ' : ''}${track.title || track.filename}`;
    playerSeek.value = '0';
    playerTimer.textContent = '0:00 / 0:00';
    highlightPlayingRow();

    audio.play()
      .then(() => {
        setPlayerPlayState(true);
        addLog(`Lecture en cours : ${track.title || track.filename}`, 'ok');
      })
      .catch((err) => {
        setPlayerPlayState(false);
        addLog(`Erreur de lecture audio : ${err.message}`, 'err');
      });
  }

  playerBtnPlay?.addEventListener('click', () => {
    if (!audio.src) {
      const visible = getVisibleTracks();
      const first = getSelectedTracks()[0] || visible[0];
      if (first) playTrack(first);
      return;
    }

    if (audio.paused) {
      audio.play().catch((err) => addLog(`Lecture impossible : ${err.message}`, 'err'));
    } else {
      audio.pause();
    }
  });

  audio.addEventListener('play', () => {
    setPlayerPlayState(true);
  });

  audio.addEventListener('pause', () => {
    setPlayerPlayState(false);
  });

  audio.addEventListener('timeupdate', () => {
    if (!isSeeking && Number.isFinite(audio.duration) && audio.duration > 0) {
      playerSeek.value = String(Math.round((audio.currentTime / audio.duration) * 1000));
      playerTimer.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
    }
  });

  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      playerTimer.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
    }
  });

  audio.addEventListener('ended', () => {
    setPlayerPlayState(false);
    const visible = getVisibleTracks();
    const curIdx = visible.findIndex((t) => t.uid === currentPlayingUid);
    if (curIdx !== -1 && curIdx + 1 < visible.length) {
      playTrack(visible[curIdx + 1]);
    }
  });

  audio.addEventListener('error', () => {
    setPlayerPlayState(false);
    addLog('Erreur lors du décodage ou streaming du fichier audio.', 'err');
  });

  const startSeek = () => { isSeeking = true; };
  const endSeek = () => { isSeeking = false; };
  playerSeek?.addEventListener('mousedown', startSeek);
  playerSeek?.addEventListener('pointerdown', startSeek);
  playerSeek?.addEventListener('touchstart', startSeek, { passive: true });
  window.addEventListener('mouseup', endSeek);
  window.addEventListener('pointerup', endSeek);
  window.addEventListener('touchend', endSeek);

  playerSeek?.addEventListener('input', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      const ratio = Number(playerSeek.value) / 1000;
      const seekTime = ratio * audio.duration;
      playerTimer.textContent = `${formatTime(seekTime)} / ${formatTime(audio.duration)}`;
    }
  });

  playerSeek?.addEventListener('change', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      const ratio = Number(playerSeek.value) / 1000;
      audio.currentTime = ratio * audio.duration;
    }
    isSeeking = false;
  });

  // --- SÉLECTION DE DOSSIER (NATIF WINDOWS DISQUE OU NAVIGATEUR WEBKITDIRECTORY) ---
  async function openFolderDialog() {
    if (pickerInFlight) return;
    if (window.location.protocol.startsWith('http')) {
      pickerInFlight = true;
      const folderBtnLabel = btnOpenFolder?.querySelector('.btn-label') || btnOpenFolder;
      const originalText = folderBtnLabel ? folderBtnLabel.textContent : '';
      if (folderBtnLabel) folderBtnLabel.textContent = 'Ouverture...';
      if (btnOpenFolder) btnOpenFolder.disabled = true;
      try {
        const res = await fetch('/api/pick-folder');
        if (res.ok) {
          const data = await res.json();
          if (data.supported) {
            if (!data.cancelled && data.folder) {
              await loadServerFolder(data.folder);
            }
            return;
          }
        }
      } catch (_) {
        // Fallback navigateur ci-dessous
      } finally {
        pickerInFlight = false;
        if (folderBtnLabel) folderBtnLabel.textContent = originalText;
        if (btnOpenFolder) btnOpenFolder.disabled = false;
      }
    }

    folderInput.value = '';
    folderInput.click();
  }

  async function loadServerFolder(folderPath) {
    const cleanPath = String(folderPath || '').trim();
    if (!cleanPath) return;

    try {
      const res = await fetch(`/api/list?folder=${encodeURIComponent(cleanPath)}`);
      const data = await res.json();
      if (!res.ok) {
        addLog(data.error || 'Impossible de charger le dossier.', 'err');
        showSaveStatus(data.error || 'Dossier inaccessible', 'err');
        return;
      }

      importGeneration += 1;
      clearTracks();

      currentServerFolder = data.folder || cleanPath;
      currentFolder = currentServerFolder;
      if (currentFolderPath) currentFolderPath.value = currentServerFolder;
      serverSubfolders = (data.subfolders || []).map(normalizeRelFolder);

      tracks = (data.tracks || []).map((t, i) => ({
        ...t,
        uid: nextUid++,
        id: i + 1,
        relFolder: normalizeRelFolder(t.relFolder),
        cover: t.cover || '/default-cover.svg',
        coverHash: t.coverHash || 'none',
        isObjectUrl: false,
        modifiedInBrowser: false
      }));

      activeSubfolder = '__all__';
      const visible = getVisibleTracks();
      if (visible.length > 0) {
        selectedUids.add(visible[0].uid);
        anchorUid = visible[0].uid;
        focusUid = visible[0].uid;
      }

      buildFolderTree();
      renderTracksList();
      updateEditorFields();
      addLog(`Dossier disque chargé : ${currentServerFolder} (${tracks.length} MP3).`, 'ok');
    } catch (err) {
      addLog(`Erreur chargement dossier : ${err.message}`, 'err');
    }
  }

  btnOpenFolder?.addEventListener('click', openFolderDialog);
  btnOpenFiles?.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });

  currentFolderPath?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      loadServerFolder(currentFolderPath.value);
    }
  });

  folderInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      importFileList(Array.from(e.target.files));
    }
  });

  fileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      importFileList(Array.from(e.target.files));
    }
  });

  // --- PARSING ID3 CLIENT POUR IMPORT NAVIGATEUR / GLISSER-DÉPOSER ---
  async function parseBrowserMp3File(file) {
    if (!ID3 || !file) return null;
    const headLen = Math.min(64, file.size);
    const headBuf = new Uint8Array(await file.slice(0, headLen).arrayBuffer());
    const header = ID3.parseHeaderInfo(headBuf);

    let tagBytes = new Uint8Array(0);
    if (header) {
      const readLen = Math.min(header.totalSize, file.size);
      tagBytes = new Uint8Array(await file.slice(0, readLen).arrayBuffer());
    }

    let tailBytes = null;
    if (file.size >= 128) {
      tailBytes = new Uint8Array(await file.slice(file.size - 128, file.size).arrayBuffer());
    }

    const parsed = ID3.parseId3FromBuffer(tagBytes, {
      tailBytes: header ? null : tailBytes
    });

    if (
      header &&
      tailBytes &&
      !parsed.title &&
      !parsed.artist &&
      !parsed.album &&
      !parsed.track &&
      !parsed.genre &&
      !parsed.year
    ) {
      const v1 = ID3.parseId3FromBuffer(new Uint8Array(0), { tailBytes });
      parsed.title = v1.title;
      parsed.artist = v1.artist;
      parsed.album = v1.album;
      parsed.track = v1.track;
      parsed.genre = v1.genre;
      parsed.year = v1.year;
    }

    return parsed;
  }

  async function hydrateBrowserTracksId3(targetTracks, gen) {
    const queue = [...targetTracks];
    const concurrency = 6;
    let processed = 0;

    async function worker() {
      while (queue.length > 0) {
        if (gen !== importGeneration) return;
        const track = queue.shift();
        if (!track || !track.file) continue;

        try {
          const parsed = await parseBrowserMp3File(track.file);
          if (gen !== importGeneration) return;
          if (parsed) {
            if (parsed.title) track.title = parsed.title;
            track.artist = parsed.artist || '';
            track.album = parsed.album || '';
            track.track = parsed.track || '';
            track.genre = parsed.genre || '';
            track.year = parsed.year || '';

            revokeTrackObjectUrl(track);
            if (parsed.picture && parsed.picture.data && parsed.picture.data.length > 0) {
              const blob = new Blob([parsed.picture.data], { type: parsed.picture.mime || 'image/jpeg' });
              track.cover = URL.createObjectURL(blob);
              track.isObjectUrl = true;
              track.hasCover = true;
              track.coverMime = parsed.picture.mime;
              track.coverHash = parsed.picture.hash;
            } else {
              track.cover = '/default-cover.svg';
              track.isObjectUrl = false;
              track.hasCover = false;
              track.coverMime = null;
              track.coverHash = 'none';
            }
          }
        } catch (_) {
          // Garde les métadonnées par défaut sans bloquer les autres pistes
        }

        processed += 1;
        if (processed % 12 === 0 && gen === importGeneration) {
          renderTracksList();
          updateEditorFields();
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));

    if (gen === importGeneration) {
      renderTracksList();
      updateEditorFields();
      const coversFound = targetTracks.filter((t) => t.hasCover).length;
      addLog(`Tags ID3 et pochettes extraits (${coversFound}/${targetTracks.length} pochette(s) trouvée(s)).`, 'ok');
    }
  }

  function importFileList(fileArray) {
    const mp3List = fileArray.filter((f) => f.name.toLowerCase().endsWith('.mp3'));
    if (mp3List.length === 0) {
      addLog('Aucun fichier .mp3 trouvé dans la sélection.', 'warn');
      showSaveStatus('Aucun fichier .mp3 trouvé.', 'warn');
      return;
    }

    const gen = ++importGeneration;
    clearTracks();
    currentServerFolder = '';

    const sample = mp3List[0];
    const rels = mp3List.map((f) => (f._relPath || f.webkitRelativePath || f.name).replace(/\\/g, '/'));
    const multiSegmentRoots = new Set(
      rels.map((r) => r.split('/').filter(Boolean)).filter((p) => p.length >= 2).map((p) => p[0])
    );
    const singleRootPrefix = multiSegmentRoots.size === 1 && rels.every((r) => r.includes('/'))
      ? Array.from(multiSegmentRoots)[0]
      : null;

    if (singleRootPrefix) {
      currentFolder = singleRootPrefix;
    } else if (multiSegmentRoots.size > 1) {
      currentFolder = `${multiSegmentRoots.size} dossiers importés (${mp3List.length} MP3)`;
    } else {
      currentFolder = `${mp3List.length} fichier(s) importé(s)`;
    }
    if (currentFolderPath) currentFolderPath.value = currentFolder;

    tracks = mp3List.map((file, idx) => {
      const rawRel = file._relPath || file.webkitRelativePath || file.name;
      const parts = rawRel.replace(/\\/g, '/').split('/').filter(Boolean);
      let relFolder = '.';
      if (singleRootPrefix && parts.length > 2) {
        relFolder = parts.slice(1, -1).join('/');
      } else if (!singleRootPrefix && parts.length > 1) {
        relFolder = parts.slice(0, -1).join('/');
      }

      const baseName = file.name.replace(/\.mp3$/i, '');
      return {
        uid: nextUid++,
        id: idx + 1,
        file,
        fileHandle: file._handle || null,
        filename: file.name,
        relFolder: normalizeRelFolder(relFolder),
        title: baseName,
        artist: '',
        album: '',
        track: '',
        genre: '',
        year: '',
        size: file.size,
        hasCover: false,
        coverMime: null,
        coverHash: 'none',
        cover: '/default-cover.svg',
        isObjectUrl: false,
        modifiedInBrowser: false
      };
    });

    activeSubfolder = '__all__';
    const visible = getVisibleTracks();
    if (visible.length > 0) {
      selectedUids.add(visible[0].uid);
      anchorUid = visible[0].uid;
      focusUid = visible[0].uid;
    }

    buildFolderTree();
    renderTracksList();
    updateEditorFields();
    addLog(`${tracks.length} fichier(s) MP3 importé(s) — lecture des tags ID3 & pochettes...`, 'info');
    hydrateBrowserTracksId3(tracks, gen);
  }

  // --- EXPLORATEUR HIÉRARCHIQUE DES DOSSIERS & SOUS-DOSSIERS ---
  function buildFolderTree() {
    folderTreeList.innerHTML = '';

    const createItem = ({ folderKey, label, count, depth, title, isOpenIcon = false }) => {
      const li = document.createElement('li');
      li.className = `folder-tree-item ${activeSubfolder === folderKey ? 'active' : ''}`;
      li.setAttribute('data-folder', folderKey);
      li.style.paddingLeft = `${10 + depth * 14}px`;

      const nameCol = document.createElement('span');
      nameCol.className = 'folder-name-col';
      nameCol.title = title || label;
      nameCol.appendChild(createFolderIcon(isOpenIcon));
      const labelSpan = document.createElement('span');
      labelSpan.className = 'folder-label-text';
      labelSpan.textContent = label;
      nameCol.appendChild(labelSpan);

      const badge = document.createElement('span');
      badge.className = 'folder-count-badge';
      badge.textContent = String(count);

      li.appendChild(nameCol);
      li.appendChild(badge);
      li.addEventListener('click', () => {
        activeSubfolder = folderKey;
        updateTreeActiveState();
        renderTracksList();
        addLog(`Dossier filtré : ${folderKey === '__all__' ? 'Tous les dossiers' : folderKey}`);
      });
      return li;
    };

    // 1. Tous les dossiers
    folderTreeList.appendChild(createItem({
      folderKey: '__all__',
      label: 'Tous les dossiers',
      count: tracks.length,
      depth: 0,
      title: 'Afficher toutes les pistes',
      isOpenIcon: true
    }));

    // Collecter tous les chemins de dossiers (même parents intermédiaires)
    const allFolderSet = new Set(serverSubfolders);
    let rootDirectCount = 0;
    tracks.forEach((t) => {
      const rf = normalizeRelFolder(t.relFolder);
      if (rf === '.') {
        rootDirectCount += 1;
      } else {
        const segs = rf.split('/');
        for (let i = 1; i <= segs.length; i++) {
          allFolderSet.add(segs.slice(0, i).join('/'));
        }
      }
    });

    if (rootDirectCount > 0 && allFolderSet.size > 0) {
      folderTreeList.appendChild(createItem({
        folderKey: '.',
        label: '(Racine)',
        count: rootDirectCount,
        depth: 0,
        title: 'Fichiers à la racine du dossier'
      }));
    }

    const sortedFolders = Array.from(allFolderSet)
      .filter((f) => f && f !== '.')
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

    sortedFolders.forEach((folder) => {
      const depth = folder.split('/').length - 1;
      const folderName = folder.split('/').pop() || folder;
      const recursiveCount = tracks.filter(
        (t) => t.relFolder === folder || t.relFolder.startsWith(`${folder}/`)
      ).length;

      folderTreeList.appendChild(createItem({
        folderKey: folder,
        label: `${depth > 0 ? '↳ ' : ''}${folderName}`,
        count: recursiveCount,
        depth,
        title: folder
      }));
    });
  }

  function updateTreeActiveState() {
    folderTreeList.querySelectorAll('.folder-tree-item').forEach((el) => {
      if (el.getAttribute('data-folder') === activeSubfolder) {
        el.classList.add('active');
      } else {
        el.classList.remove('active');
      }
    });
  }

  // --- FILTRAGE & TRI MULTI-CRITÈRES ---
  function parseLeadingInt(val) {
    const m = String(val || '').trim().match(/^(\d+)/);
    return m ? Number.parseInt(m[1], 10) : Number.POSITIVE_INFINITY;
  }

  function getVisibleTracks() {
    const filterText = (filterInput?.value || '').toLowerCase().trim();
    let list = [...tracks];

    if (activeSubfolder === '.') {
      list = list.filter((t) => t.relFolder === '.');
    } else if (activeSubfolder !== '__all__') {
      list = list.filter(
        (t) => t.relFolder === activeSubfolder || t.relFolder.startsWith(`${activeSubfolder}/`)
      );
    }

    if (filterText) {
      list = list.filter((t) =>
        (t.filename || '').toLowerCase().includes(filterText) ||
        (t.title || '').toLowerCase().includes(filterText) ||
        (t.artist || '').toLowerCase().includes(filterText) ||
        (t.album || '').toLowerCase().includes(filterText) ||
        (t.genre || '').toLowerCase().includes(filterText) ||
        (t.year || '').toLowerCase().includes(filterText)
      );
    }

    list.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'size') {
        cmp = (Number(a.size) || 0) - (Number(b.size) || 0);
      } else if (sortField === 'track') {
        const na = parseLeadingInt(a.track);
        const nb = parseLeadingInt(b.track);
        if (na !== nb) cmp = na - nb;
        else cmp = (a.filename || '').localeCompare(b.filename || '', undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortField === 'year') {
        const ya = parseLeadingInt(a.year);
        const yb = parseLeadingInt(b.year);
        if (ya !== yb) cmp = ya - yb;
        else cmp = (a.filename || '').localeCompare(b.filename || '', undefined, { numeric: true, sensitivity: 'base' });
      } else {
        const va = String(a[sortField] || '');
        const vb = String(b[sortField] || '');
        cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
      }

      if (cmp === 0) {
        cmp = (a.filename || '').localeCompare(b.filename || '', undefined, { numeric: true, sensitivity: 'base' });
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }

  function renderTracksList() {
    tracksList.innerHTML = '';
    const visibleTracks = getVisibleTracks();

    if (visibleTracks.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'empty-hint';
      emptyLi.textContent = tracks.length === 0
        ? 'Chargez un dossier pour afficher les fichiers MP3.'
        : 'Aucun fichier MP3 ne correspond au filtre actif.';
      tracksList.appendChild(emptyLi);
      selectionCounter.textContent = `${selectedUids.size} sélectionné(s)`;
      return;
    }

    const fragment = document.createDocumentFragment();
    visibleTracks.forEach((item, rowIndex) => {
      const li = document.createElement('li');
      li.setAttribute('data-uid', String(item.uid));
      li.setAttribute('data-row-index', String(rowIndex));

      const isSelected = selectedUids.has(item.uid);
      if (isSelected) li.classList.add('selected');
      li.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (item.uid === currentPlayingUid) {
        li.classList.add('now-playing');
        li.setAttribute('aria-current', 'true');
      }

      const idxSpan = document.createElement('span');
      idxSpan.className = 'track-index-num';
      idxSpan.textContent = item.track || String(rowIndex + 1).padStart(2, '0');

      const thumb = document.createElement('img');
      thumb.className = 'track-thumb';
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.src = item.cover || '/default-cover.svg';
      thumb.addEventListener('error', () => {
        if (!thumb.getAttribute('src')?.endsWith('/default-cover.svg')) {
          thumb.src = '/default-cover.svg';
        }
      });

      const mainInfo = document.createElement('div');
      mainInfo.className = 'track-main-info';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'track-title';
      titleSpan.textContent = item.title || item.filename;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'track-meta';
      const sizeMo = ((item.size || 0) / 1024 / 1024).toFixed(1);
      const yearPart = item.year ? ` • ${item.year}` : '';
      metaSpan.textContent = `${item.artist || 'Artiste inconnu'} • ${item.album || 'Sans album'}${yearPart} (${sizeMo} Mo)`;

      mainInfo.appendChild(titleSpan);
      mainInfo.appendChild(metaSpan);

      li.appendChild(idxSpan);
      li.appendChild(thumb);
      li.appendChild(mainInfo);

      li.addEventListener('click', (e) => {
        handleTrackClick(item.uid, rowIndex, e);
      });

      li.addEventListener('dblclick', () => {
        playTrack(item);
      });

      fragment.appendChild(li);
    });

    tracksList.appendChild(fragment);
    selectionCounter.textContent = `${selectedUids.size} sélectionné(s)`;
  }

  function highlightPlayingRow() {
    tracksList.querySelectorAll('li[data-uid]').forEach((li) => {
      const uid = Number(li.getAttribute('data-uid'));
      if (uid === currentPlayingUid) {
        li.classList.add('now-playing');
        li.setAttribute('aria-current', 'true');
      } else {
        li.classList.remove('now-playing');
        li.removeAttribute('aria-current');
      }
    });
  }

  // --- SÉLECTION MULTIPLE WINDOWS (CLIC, CTRL, SHIFT, FLÈCHES, CTRL+A) ---
  function handleTrackClick(uid, rowIndex, event) {
    const visibleTracks = getVisibleTracks();

    if (event.shiftKey) {
      let anchorRow = visibleTracks.findIndex((t) => t.uid === anchorUid);
      if (anchorRow === -1) {
        anchorRow = rowIndex;
        anchorUid = uid;
      }
      const start = Math.min(anchorRow, rowIndex);
      const end = Math.max(anchorRow, rowIndex);
      if (!event.ctrlKey && !event.metaKey) {
        selectedUids.clear();
      }
      for (let i = start; i <= end; i++) {
        selectedUids.add(visibleTracks[i].uid);
      }
      focusUid = uid;
    } else if (event.ctrlKey || event.metaKey) {
      if (selectedUids.has(uid)) {
        selectedUids.delete(uid);
      } else {
        selectedUids.add(uid);
      }
      anchorUid = uid;
      focusUid = uid;
    } else {
      selectedUids.clear();
      selectedUids.add(uid);
      anchorUid = uid;
      focusUid = uid;
    }

    renderTracksList();
    updateEditorFields();
    tracksList.focus({ preventScroll: true });
  }

  function selectAllVisible() {
    const visible = getVisibleTracks();
    selectedUids.clear();
    visible.forEach((t) => selectedUids.add(t.uid));
    if (visible.length > 0) {
      anchorUid = visible[0].uid;
      focusUid = visible[visible.length - 1].uid;
    }
    renderTracksList();
    updateEditorFields();
    addLog(`${selectedUids.size} morceau(x) sélectionné(s).`);
  }

  btnSelectAll?.addEventListener('click', selectAllVisible);

  function handleListNavigationKey(e) {
    const visible = getVisibleTracks();
    if (visible.length === 0) return false;

    const isNavKey =
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Home' ||
      e.key === 'End';
    if (!isNavKey) return false;

    e.preventDefault();
    let curRow = visible.findIndex((t) => t.uid === focusUid);
    if (curRow === -1) {
      curRow = visible.findIndex((t) => selectedUids.has(t.uid));
    }

    let nextRow;
    if (e.key === 'Home') {
      nextRow = 0;
    } else if (e.key === 'End') {
      nextRow = visible.length - 1;
    } else if (e.key === 'ArrowDown') {
      nextRow = curRow === -1 ? 0 : Math.min(visible.length - 1, curRow + 1);
    } else {
      nextRow = curRow === -1 ? 0 : Math.max(0, curRow - 1);
    }

    const nextTrack = visible[nextRow];
    if (e.shiftKey) {
      let anchorRow = visible.findIndex((t) => t.uid === anchorUid);
      if (anchorRow === -1) {
        anchorRow = curRow === -1 ? nextRow : curRow;
        anchorUid = visible[anchorRow].uid;
      }
      const start = Math.min(anchorRow, nextRow);
      const end = Math.max(anchorRow, nextRow);
      selectedUids.clear();
      for (let i = start; i <= end; i++) {
        selectedUids.add(visible[i].uid);
      }
      focusUid = nextTrack.uid;
    } else {
      selectedUids.clear();
      selectedUids.add(nextTrack.uid);
      anchorUid = nextTrack.uid;
      focusUid = nextTrack.uid;
    }

    renderTracksList();
    updateEditorFields();

    const targetLi = tracksList.querySelector(`li[data-uid="${nextTrack.uid}"]`);
    if (targetLi) targetLi.scrollIntoView({ block: 'nearest' });
    return true;
  }

  window.addEventListener('keydown', (e) => {
    const activeEl = document.activeElement;
    const tag = activeEl ? activeEl.tagName : '';
    const isEditingText = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    const editorActive = document.getElementById('tab-editor')?.classList.contains('active');

    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && !isEditingText && editorActive) {
      e.preventDefault();
      selectAllVisible();
      return;
    }

    if (e.code === 'Space' && !isEditingText && tag !== 'BUTTON') {
      e.preventDefault();
      playerBtnPlay?.click();
      return;
    }

    if (editorActive && !isEditingText) {
      if (e.key === 'Enter' && activeEl === tracksList && focusUid !== null) {
        const target = getTrackByUid(focusUid);
        if (target) playTrack(target);
        return;
      }
      handleListNavigationKey(e);
    }
  });

  // --- ÉDITION DES MÉTADONNÉES & POCHETTE À DROITE ---
  function computeCommonField(selected, key) {
    const firstVal = String(selected[0][key] ?? '');
    const allSame = selected.every((t) => String(t[key] ?? '') === firstVal);
    return { mixed: !allSame, value: allSame ? firstVal : '' };
  }

  function updateEditorFields() {
    const selected = getSelectedTracks();
    const hasBrowserModified = selected.some((t) => t.modifiedInBrowser && !t.fullPath && !t.fileHandle);
    if (btnDownloadModified) {
      btnDownloadModified.style.display = hasBrowserModified && selected.length === 1 ? 'inline-block' : 'none';
    }

    if (selected.length === 0) {
      fieldConfigs.forEach(({ input, placeholder }) => {
        if (!input) return;
        input.value = '';
        input.placeholder = placeholder;
        input.dataset.mixed = 'false';
        input.dataset.dirty = 'false';
      });
      trackCover.src = '/default-cover.svg';
      if (coverMultiBadge) coverMultiBadge.style.display = 'none';
      editingTargetTitle.textContent = 'Aucun morceau sélectionné';
      if (metaFolder) metaFolder.textContent = '—';
      if (metaSize) metaSize.textContent = '—';
      if (metaCoverStatus) metaCoverStatus.textContent = '—';
      if (metaStorageMode) metaStorageMode.textContent = '—';
      return;
    }

    if (selected.length === 1) {
      const track = selected[0];
      fieldConfigs.forEach(({ key, input, placeholder }) => {
        if (!input) return;
        input.value = track[key] || '';
        input.placeholder = placeholder;
        input.dataset.mixed = 'false';
        input.dataset.dirty = 'false';
      });

      trackCover.src = track.cover || '/default-cover.svg';
      if (coverMultiBadge) coverMultiBadge.style.display = 'none';
      editingTargetTitle.textContent = track.filename;

      if (metaFolder) metaFolder.textContent = track.relFolder === '.' ? '(Racine)' : track.relFolder;
      if (metaSize) metaSize.textContent = formatBytesMo(track.size);
      if (metaCoverStatus) {
        metaCoverStatus.textContent = track.hasCover ? `Intégrée (${track.coverMime || 'image'})` : 'Aucune pochette';
      }
      if (metaStorageMode) {
        metaStorageMode.textContent = track.fullPath
          ? 'Disque local (écriture directe)'
          : (track.fileHandle ? 'Dossier autorisé (écriture directe)' : 'Session navigateur');
      }
      return;
    }

    // Édition groupée (> 1 piste sélectionnée)
    fieldConfigs.forEach(({ key, input, placeholder }) => {
      if (!input) return;
      const { mixed, value } = computeCommonField(selected, key);
      input.value = value;
      input.placeholder = mixed ? '<Valeurs multiples — inchangé si vide>' : placeholder;
      input.dataset.mixed = mixed ? 'true' : 'false';
      input.dataset.dirty = 'false';
    });

    const coverHashes = new Set(selected.map((t) => t.coverHash || 'none'));
    if (coverHashes.size === 1) {
      const commonHash = Array.from(coverHashes)[0];
      trackCover.src = commonHash === 'none' ? '/default-cover.svg' : (selected[0].cover || '/default-cover.svg');
      if (coverMultiBadge) coverMultiBadge.style.display = 'none';
      if (metaCoverStatus) {
        metaCoverStatus.textContent = commonHash === 'none' ? 'Aucune pochette' : `Identique (${selected[0].coverMime || 'image'})`;
      }
    } else {
      trackCover.src = '/default-cover.svg';
      if (coverMultiBadge) coverMultiBadge.style.display = 'block';
      if (metaCoverStatus) metaCoverStatus.textContent = 'Pochettes différentes';
    }

    const totalSize = selected.reduce((sum, t) => sum + (Number(t.size) || 0), 0);
    editingTargetTitle.textContent = `Édition groupée (${selected.length} pistes)`;
    if (metaFolder) metaFolder.textContent = `${selected.length} pistes sélectionnées`;
    if (metaSize) metaSize.textContent = `${formatBytesMo(totalSize)} au total`;
    if (metaStorageMode) {
      const diskCount = selected.filter((t) => Boolean(t.fullPath || t.fileHandle)).length;
      metaStorageMode.textContent = diskCount === selected.length
        ? 'Disque local (écriture directe)'
        : 'Session navigateur';
    }
  }

  async function persistTrackChanges(track, updates) {
    if (track.fullPath) {
      const payload = {
        fullPath: track.fullPath,
        tags: {}
      };
      ['title', 'artist', 'album', 'track', 'genre', 'year'].forEach((k) => {
        if (updates[k] !== undefined) payload.tags[k] = updates[k];
      });
      if (updates.coverAction) payload.coverAction = updates.coverAction;
      if (updates.coverDataUrl) payload.coverDataUrl = updates.coverDataUrl;

      const res = await fetch('/api/save-tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Erreur sauvegarde ${track.filename}`);
      }
      if (data.track) {
        track.title = data.track.title;
        track.artist = data.track.artist;
        track.album = data.track.album;
        track.track = data.track.track;
        track.genre = data.track.genre;
        track.year = data.track.year;
        track.size = data.track.size;
        track.mtimeMs = data.track.mtimeMs;
        track.hasCover = data.track.hasCover;
        track.coverMime = data.track.coverMime;
        track.coverHash = data.track.coverHash;
        track.cover = data.track.cover;
      }
      return 'disk';
    }

    // Mode navigateur (FileSystemFileHandle ou Blob en mémoire)
    ['title', 'artist', 'album', 'track', 'genre', 'year'].forEach((k) => {
      if (updates[k] !== undefined) track[k] = updates[k];
    });

    if (track.file && ID3) {
      const origBytes = new Uint8Array(await track.file.arrayBuffer());
      const id3Updates = { ...updates };
      if (updates.coverAction === 'set' && updates.coverDataUrl) {
        const decoded = ID3.decodeDataUrl(updates.coverDataUrl);
        if (!decoded) throw new Error('Image de pochette invalide.');
        id3Updates.coverData = decoded.data;
        id3Updates.coverMime = decoded.mime;

        revokeTrackObjectUrl(track);
        track.cover = URL.createObjectURL(new Blob([decoded.data], { type: decoded.mime }));
        track.isObjectUrl = true;
        track.hasCover = true;
        track.coverMime = decoded.mime;
        track.coverHash = ID3.computeCoverHash(decoded.mime, decoded.data);
      } else if (updates.coverAction === 'delete') {
        revokeTrackObjectUrl(track);
        track.cover = '/default-cover.svg';
        track.isObjectUrl = false;
        track.hasCover = false;
        track.coverMime = null;
        track.coverHash = 'none';
      }

      const nextBytes = ID3.buildId3v23TagAndReplace(origBytes, id3Updates);
      if (track.fileHandle) {
        const writable = await track.fileHandle.createWritable();
        await writable.write(nextBytes);
        await writable.close();
        track.file = await track.fileHandle.getFile();
        track.size = track.file.size;
        return 'disk';
      }

      track.file = new File([nextBytes], track.filename, { type: 'audio/mpeg' });
      track.size = track.file.size;
      track.modifiedInBrowser = true;
      return 'memory';
    }

    return 'memory';
  }

  // Sauvegarde du formulaire métadonnées
  metadataForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const selected = getSelectedTracks();
    if (selected.length === 0) return;

    const updates = {};
    fieldConfigs.forEach(({ key, input }) => {
      if (!input) return;
      const isMixed = input.dataset.mixed === 'true';
      const isDirty = input.dataset.dirty === 'true';
      if (!isMixed || isDirty) {
        updates[key] = input.value.trim();
      }
    });

    let diskCount = 0;
    let memCount = 0;
    let errors = 0;

    for (const track of selected) {
      try {
        const mode = await persistTrackChanges(track, updates);
        if (mode === 'disk') diskCount += 1;
        else memCount += 1;
      } catch (err) {
        errors += 1;
        addLog(`Échec sauvegarde ${track.filename} : ${err.message}`, 'err');
      }
    }

    renderTracksList();
    updateEditorFields();

    if (errors > 0) {
      showSaveStatus(`${errors} erreur(s) lors de l'enregistrement.`, 'err');
    } else if (diskCount === selected.length) {
      showSaveStatus(`Enregistré sur le disque (${diskCount} piste(s)) !`, 'ok');
      addLog(`Métadonnées enregistrées sur disque pour ${diskCount} piste(s).`, 'ok');
    } else {
      showSaveStatus(`Mis à jour en session (${memCount}) — utilisez "Ouvrir un dossier" pour écrire sur disque.`, 'warn');
      addLog(`Métadonnées mises à jour en session navigateur pour ${memCount} piste(s).`, 'warn');
    }
  });

  btnDownloadModified?.addEventListener('click', () => {
    const selected = getSelectedTracks();
    if (selected.length !== 1 || !selected[0].file) return;
    const track = selected[0];
    const url = URL.createObjectURL(track.file);
    const a = document.createElement('a');
    a.href = url;
    a.download = track.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  // --- NUMÉROTATION INTELLIGENTE DES PISTES ---
  btnApplySmartTrack?.addEventListener('click', async () => {
    const selected = getSelectedTracks();
    if (selected.length === 0) {
      showSaveStatus('Sélectionnez au moins une piste.', 'warn');
      return;
    }

    const mode = smartTrackMode.value;
    const visible = getVisibleTracks();
    const visibleOrder = new Map(visible.map((t, idx) => [t.uid, idx]));

    const ordered = [...selected];
    if (mode === 'order' || mode === 'total') {
      ordered.sort((a, b) => {
        const ia = visibleOrder.has(a.uid) ? visibleOrder.get(a.uid) : Number.MAX_SAFE_INTEGER;
        const ib = visibleOrder.has(b.uid) ? visibleOrder.get(b.uid) : Number.MAX_SAFE_INTEGER;
        return ia - ib;
      });
    } else if (mode === 'title') {
      ordered.sort((a, b) =>
        (a.title || a.filename).localeCompare(b.title || b.filename, undefined, { numeric: true, sensitivity: 'base' })
      );
    } else if (mode === 'filename') {
      ordered.sort((a, b) =>
        a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' })
      );
    }

    const totalStr = String(ordered.length).padStart(2, '0');
    let savedDisk = 0;

    for (let i = 0; i < ordered.length; i++) {
      const t = ordered[i];
      let nextTrackNum;
      if (mode === 'extract') {
        const match = t.filename.match(/^(\d{1,3})[\s._-]+/);
        nextTrackNum = match ? match[1].padStart(2, '0') : String(i + 1).padStart(2, '0');
      } else if (mode === 'total') {
        nextTrackNum = `${String(i + 1).padStart(2, '0')}/${totalStr}`;
      } else {
        nextTrackNum = String(i + 1).padStart(2, '0');
      }

      try {
        const resMode = await persistTrackChanges(t, { track: nextTrackNum });
        if (resMode === 'disk') savedDisk += 1;
      } catch (err) {
        addLog(`Erreur numérotation ${t.filename} : ${err.message}`, 'err');
      }
    }

    renderTracksList();
    updateEditorFields();
    if (savedDisk === ordered.length) {
      showSaveStatus(`Numérotation (${mode}) enregistrée sur disque !`, 'ok');
    } else {
      showSaveStatus(`Numérotation (${mode}) appliquée à ${ordered.length} piste(s).`, 'ok');
    }
    addLog(`Numérotation intelligente (${mode}) appliquée à ${ordered.length} piste(s).`, 'ok');
  });

  // --- TRI & FILTRE ---
  sortSelect?.addEventListener('change', () => {
    sortField = sortSelect.value;
    renderTracksList();
  });

  btnSortDir?.addEventListener('click', () => {
    sortAsc = !sortAsc;
    btnSortDir.classList.toggle('is-desc', !sortAsc);
    btnSortDir.setAttribute('aria-label', sortAsc ? 'Ordre de tri croissant' : 'Ordre de tri décroissant');
    renderTracksList();
  });

  filterInput?.addEventListener('input', () => {
    renderTracksList();
  });

  // --- GESTION DE LA POCHETTE (DRAG & DROP / UPLOAD / SUPPRESSION) ---
  btnChangeCover?.addEventListener('click', () => {
    coverFileInput.value = '';
    coverFileInput.click();
  });

  coverFileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      applyCoverFile(e.target.files[0]);
    }
  });

  btnDeleteCover?.addEventListener('click', async () => {
    const targetTracks = getSelectedTracks();
    if (targetTracks.length === 0) return;

    let errors = 0;
    for (const track of targetTracks) {
      try {
        await persistTrackChanges(track, { coverAction: 'delete' });
      } catch (err) {
        errors += 1;
        addLog(`Erreur suppression pochette ${track.filename} : ${err.message}`, 'err');
      }
    }

    renderTracksList();
    updateEditorFields();
    if (errors === 0) {
      showSaveStatus(`Pochette supprimée (${targetTracks.length} piste(s)).`, 'ok');
      addLog(`Pochette supprimée pour ${targetTracks.length} piste(s).`, 'warn');
    } else {
      showSaveStatus('Erreur lors de la suppression de pochette.', 'err');
    }
  });

  coverDropTarget?.addEventListener('dragover', (e) => {
    e.preventDefault();
    coverDropTarget.style.borderColor = '#3b82f6';
  });
  coverDropTarget?.addEventListener('dragleave', () => {
    coverDropTarget.style.borderColor = 'var(--border)';
  });
  coverDropTarget?.addEventListener('drop', (e) => {
    e.preventDefault();
    coverDropTarget.style.borderColor = 'var(--border)';
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp)$/i.test(file.name)) {
        applyCoverFile(file);
      }
    }
  });

  function applyCoverFile(imageFile) {
    const targetTracks = getSelectedTracks();
    if (targetTracks.length === 0) {
      showSaveStatus('Sélectionnez au moins un morceau.', 'warn');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const dataUrl = evt.target.result;
      if (typeof dataUrl !== 'string') return;

      let diskCount = 0;
      let errors = 0;
      for (const track of targetTracks) {
        try {
          const mode = await persistTrackChanges(track, {
            coverAction: 'set',
            coverDataUrl: dataUrl
          });
          if (mode === 'disk') diskCount += 1;
        } catch (err) {
          errors += 1;
          addLog(`Erreur pochette ${track.filename} : ${err.message}`, 'err');
        }
      }

      renderTracksList();
      updateEditorFields();
      if (errors > 0) {
        showSaveStatus('Erreur lors de la mise à jour de pochette.', 'err');
      } else if (diskCount === targetTracks.length) {
        showSaveStatus(`Pochette enregistrée sur disque (${diskCount} piste(s)) !`, 'ok');
        addLog(`Nouvelle pochette enregistrée sur disque pour ${diskCount} piste(s).`, 'ok');
      } else {
        showSaveStatus(`Pochette appliquée en session (${targetTracks.length} piste(s)).`, 'ok');
        addLog(`Pochette appliquée en session pour ${targetTracks.length} piste(s).`, 'ok');
      }
    };
    reader.readAsDataURL(imageFile);
  }

  // --- GLISSER-DÉPOSER GÉNÉRAL (FICHIERS & DOSSIERS COMPLETS) ---
  dropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');

    if (!e.dataTransfer.items) {
      if (e.dataTransfer.files) importFileList(Array.from(e.dataTransfer.files));
      return;
    }

    const items = e.dataTransfer.items;
    const collectedFiles = [];

    async function readAllEntries(dirReader) {
      const all = [];
      while (true) {
        const batch = await new Promise((res, rej) => dirReader.readEntries(res, rej));
        if (!batch || batch.length === 0) break;
        all.push(...batch);
      }
      return all;
    }

    async function scanEntry(entry) {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        if (file.name.toLowerCase().endsWith('.mp3')) {
          if (entry.fullPath) {
            file._relPath = entry.fullPath.replace(/^\/+/, '');
          }
          collectedFiles.push(file);
        }
      } else if (entry.isDirectory) {
        const dirReader = entry.createReader();
        const subEntries = await readAllEntries(dirReader);
        for (const subEntry of subEntries) {
          await scanEntry(subEntry);
        }
      }
    }

    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null;
      if (entry) {
        await scanEntry(entry);
      } else if (items[i].getAsFile) {
        const f = items[i].getAsFile();
        if (f && f.name.toLowerCase().endsWith('.mp3')) collectedFiles.push(f);
      }
    }

    if (collectedFiles.length > 0) {
      importFileList(collectedFiles);
    }
  });

  dropZone?.addEventListener('click', openFolderDialog);
  dropZone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openFolderDialog();
    }
  });

  // --- ONGLETS RENOMMAGE, ORGANISATION, IA ---
  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      renamePattern.value += ' ' + chip.getAttribute('data-tag');
      updateRenamePreview();
    });
  });
  renamePattern?.addEventListener('input', updateRenamePreview);

  function updateRenamePreview() {
    const pat = renamePattern.value;
    const sample = pat
      .replace(/{Title}/g, 'One More Time')
      .replace(/{Artist}/g, 'Daft Punk')
      .replace(/{Album}/g, 'Discovery')
      .replace(/{Track}/g, '01')
      .replace(/{Year}/g, '2001');
    if (renamePreviewSample) renamePreviewSample.textContent = sample + '.mp3';
  }

  document.getElementById('btn-apply-rename')?.addEventListener('click', async () => {
    const resBox = document.getElementById('rename-results');
    const targetTracks = getSelectedTracks().length > 0 ? getSelectedTracks() : getVisibleTracks();
    const serverFiles = targetTracks.map((t) => t.fullPath).filter(Boolean);

    if (serverFiles.length === 0) {
      if (resBox) {
        resBox.textContent = 'Ouvrez d’abord un dossier local sur disque ("Ouvrir un dossier...") pour renommer directement les fichiers.';
      }
      return;
    }

    const pattern = renamePattern?.value || '{Track} - {Artist} - {Title}';
    const conflictRule = document.querySelector('input[name="conflict-rule"]:checked')?.value || 'suffix';

    try {
      const res = await fetch('/api/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: serverFiles, pattern, conflictRule })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur renommage');
      if (resBox) {
        resBox.textContent = `Renommage terminé : ${data.succeeded} renommé(s), ${data.skipped} ignoré(s), ${data.failed} erreur(s).`;
      }
      addLog(`Renommage de masse : ${data.succeeded}/${data.total} réussi(s).`, 'ok');
      if (currentServerFolder) await loadServerFolder(currentServerFolder);
    } catch (err) {
      if (resBox) resBox.textContent = `Erreur : ${err.message}`;
      addLog(`Erreur renommage : ${err.message}`, 'err');
    }
  });

  document.getElementById('btn-run-organize')?.addEventListener('click', async () => {
    const resBox = document.getElementById('organize-results');
    const targetTracks = getSelectedTracks().length > 0 ? getSelectedTracks() : getVisibleTracks();
    const serverFiles = targetTracks.map((t) => t.fullPath).filter(Boolean);

    if (!currentServerFolder || serverFiles.length === 0) {
      if (resBox) {
        resBox.textContent = 'Ouvrez d’abord un dossier local sur disque ("Ouvrir un dossier...") pour organiser les fichiers en sous-dossiers.';
      }
      return;
    }

    const mode = document.querySelector('input[name="org-pattern"]:checked')?.value || 'artist-album';
    try {
      const res = await fetch('/api/organize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: currentServerFolder, files: serverFiles, mode })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur organisation');
      if (resBox) {
        resBox.textContent = `Organisation terminée : ${data.succeeded}/${data.total} fichier(s) classé(s).`;
      }
      addLog(`Organisation automatique (${mode}) : ${data.succeeded}/${data.total} déplacé(s).`, 'ok');
      await loadServerFolder(currentServerFolder);
    } catch (err) {
      if (resBox) resBox.textContent = `Erreur : ${err.message}`;
      addLog(`Erreur organisation : ${err.message}`, 'err');
    }
  });

  // Clé API Gemini
  const savedKey = localStorage.getItem('mp3_gemini_key') || '';
  if (savedKey && geminiApiKey) geminiApiKey.value = savedKey;
  btnSaveKey?.addEventListener('click', () => {
    if (geminiApiKey) {
      localStorage.setItem('mp3_gemini_key', geminiApiKey.value.trim());
      addLog('Clé API Gemini enregistrée localement.', 'ok');
    }
  });

  document.getElementById('btn-run-ai-enrich')?.addEventListener('click', () => {
    const pBox = document.getElementById('ai-enrich-progress');
    const key = (geminiApiKey?.value || localStorage.getItem('mp3_gemini_key') || '').trim();
    const selected = getSelectedTracks();
    if (!key) {
      if (pBox) pBox.textContent = 'Renseignez d’abord une clé API Gemini valide ci-dessus.';
      return;
    }
    if (selected.length === 0) {
      if (pBox) pBox.textContent = 'Sélectionnez au moins un morceau dans l’éditeur.';
      return;
    }
    const missing = selected.filter((t) => !t.artist || !t.album || !t.hasCover).length;
    if (pBox) {
      pBox.textContent = `${selected.length} piste(s) analysée(s) localement (${missing} avec métadonnées/pochette incomplètes). Connecteur externe Gemini non activé hors ligne.`;
    }
  });

  // --- CHARGEMENT INITIAL SI PARAMÈTRE ?folder=... ---
  const urlFolder = new URLSearchParams(window.location.search).get('folder');
  if (urlFolder) {
    loadServerFolder(urlFolder);
  }
});
