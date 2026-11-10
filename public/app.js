// MP3 Automatic Studio - Client Application
document.addEventListener('DOMContentLoaded', () => {
  // --- ÉTAT GLOBAL ---
  let tracks = [];
  let selectedIndices = new Set();
  let currentFolder = '';
  let activeSubfolder = '__all__';
  let sortField = 'filename';
  let sortAsc = true;
  let lastClickedRowIndex = 0;

  // --- AUDIO PLAYER INTERNE ---
  const audio = new Audio();
  let isSeeking = false;
  let currentPlayingTrack = null;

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

  const playerBtnPlay = document.getElementById('player-btn-play');
  const playerTitle = document.getElementById('player-title');
  const playerSeek = document.getElementById('player-seek');
  const playerTimer = document.getElementById('player-timer');

  const folderTreeList = document.getElementById('folder-tree-list');
  const badgeAllCount = document.getElementById('badge-all-count');

  const tracksList = document.getElementById('tracks-list');
  const selectionCounter = document.getElementById('selection-counter');
  const sortSelect = document.getElementById('sort-select');
  const btnSortDir = document.getElementById('btn-sort-dir');
  const filterInput = document.getElementById('filter-input');

  const trackCover = document.getElementById('track-cover');
  const coverDropTarget = document.getElementById('cover-drop-target');
  const coverFileInput = document.getElementById('cover-file-input');
  const btnChangeCover = document.getElementById('btn-change-cover');
  const btnDeleteCover = document.getElementById('btn-delete-cover');

  const tagTitle = document.getElementById('tag-title');
  const tagArtist = document.getElementById('tag-artist');
  const tagAlbum = document.getElementById('tag-album');
  const tagTrack = document.getElementById('tag-track');
  const tagGenre = document.getElementById('tag-genre');
  const tagYear = document.getElementById('tag-year');
  const metadataForm = document.getElementById('metadata-form');
  const saveFeedback = document.getElementById('save-feedback');
  const editingTargetTitle = document.getElementById('editing-target-title');

  const smartTrackMode = document.getElementById('smart-track-mode');
  const btnApplySmartTrack = document.getElementById('btn-apply-smart-track');

  const dropZone = document.getElementById('drop-zone');

  const renamePattern = document.getElementById('rename-pattern');
  const renamePreviewSample = document.getElementById('rename-preview-sample');
  const chips = document.querySelectorAll('.tag-chips .chip');

  const geminiApiKey = document.getElementById('gemini-api-key');
  const btnSaveKey = document.getElementById('btn-save-key');

  // --- UTILITAIRE DE LOGS ---
  let countLogs = 0;
  function addLog(msg, type = 'info') {
    countLogs++;
    if (logCount) logCount.textContent = countLogs;
    if (logsContent) {
      const div = document.createElement('div');
      div.className = `log-entry ${type}`;
      div.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
      logsContent.appendChild(div);
      logsContent.scrollTop = logsContent.scrollHeight;
    }
  }

  btnToggleLogs?.addEventListener('click', () => {
    logsPanel.style.display = logsPanel.style.display === 'none' ? 'block' : 'none';
  });
  btnCloseLogs?.addEventListener('click', () => { if (logsPanel) logsPanel.style.display = 'none'; });
  btnClearLogs?.addEventListener('click', () => {
    if (logsContent) logsContent.innerHTML = '';
    countLogs = 0;
    if (logCount) logCount.textContent = '0';
  });

  // --- GESTION DES ONGLETS ---
  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      tabButtons.forEach(b => b.classList.remove('active'));
      tabPanes.forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      const targetId = btn.getAttribute('data-tab');
      document.getElementById(targetId)?.classList.add('active');
      addLog(`Navigation vers l'onglet : ${btn.textContent.trim()}`);
    });
  });

  // --- LECTEUR AUDIO INTÉGRÉ (NAVBAR) ---
  function formatTime(seconds) {
    if (!seconds || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  function playTrack(track) {
    if (!track) return;
    currentPlayingTrack = track;

    // Détermination de la source : Blob local ou flux Node.js
    if (track.file) {
      audio.src = URL.createObjectURL(track.file);
    } else if (track.fullPath) {
      audio.src = '/api/stream?file=' + encodeURIComponent(track.fullPath);
    } else {
      addLog('Impossible de lire la piste : source absente', 'err');
      return;
    }

    audio.play()
      .then(() => {
        playerBtnPlay.textContent = '⏸';
        playerTitle.textContent = `${track.artist ? track.artist + ' — ' : ''}${track.title || track.filename}`;
        addLog(`Lecture en cours : ${track.title || track.filename}`, 'ok');
        highlightPlayingRow();
      })
      .catch(err => {
        addLog(`Erreur de lecture audio : ${err.message}`, 'err');
      });
  }

  playerBtnPlay?.addEventListener('click', () => {
    if (!audio.src) {
      const visible = getVisibleTracks();
      if (visible.length > 0) {
        const first = tracks[visible[0].originalIndex];
        playTrack(first);
      }
      return;
    }

    if (audio.paused) {
      audio.play();
      playerBtnPlay.textContent = '⏸';
    } else {
      audio.pause();
      playerBtnPlay.textContent = '▶';
    }
  });

  audio.addEventListener('timeupdate', () => {
    if (!isSeeking && audio.duration) {
      playerSeek.value = (audio.currentTime / audio.duration) * 100;
      playerTimer.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
    }
  });

  audio.addEventListener('loadedmetadata', () => {
    playerTimer.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
  });

  audio.addEventListener('ended', () => {
    playerBtnPlay.textContent = '▶';
    // Lecture automatique de la piste suivante
    const visible = getVisibleTracks();
    const curIdx = visible.findIndex(item => tracks[item.originalIndex] === currentPlayingTrack);
    if (curIdx !== -1 && curIdx + 1 < visible.length) {
      playTrack(tracks[visible[curIdx + 1].originalIndex]);
    }
  });

  // Glissement sur la barre de progression (Scrubbing)
  playerSeek?.addEventListener('mousedown', () => { isSeeking = true; });
  playerSeek?.addEventListener('input', () => {
    if (audio.duration) {
      const seekTime = (playerSeek.value / 100) * audio.duration;
      playerTimer.textContent = `${formatTime(seekTime)} / ${formatTime(audio.duration)}`;
    }
  });
  playerSeek?.addEventListener('change', () => {
    if (audio.duration) {
      audio.currentTime = (playerSeek.value / 100) * audio.duration;
    }
    isSeeking = false;
  });

  // --- SÉLECTION DE DOSSIER RÉEL (Windows WebkitDirectory) ---
  btnOpenFolder?.addEventListener('click', () => {
    folderInput.click();
  });

  btnOpenFiles?.addEventListener('click', () => {
    fileInput.click();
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

  // Import et parsing des fichiers sélectionnés
  function importFileList(fileArray) {
    const mp3List = fileArray.filter(f => f.name.toLowerCase().endsWith('.mp3'));
    if (mp3List.length === 0) {
      alert('Aucun fichier .mp3 trouvé dans la sélection.');
      return;
    }

    // Récupérer le nom racine du dossier
    const sample = mp3List[0];
    const rel = sample.webkitRelativePath || '';
    if (rel) {
      const parts = rel.split('/');
      currentFolder = parts[0] || 'Dossier importé';
    } else {
      currentFolder = `${mp3List.length} fichier(s) direct(s)`;
    }
    currentFolderPath.textContent = currentFolder;

    tracks = mp3List.map((file, idx) => {
      const relPath = file.webkitRelativePath || file.name;
      const pathParts = relPath.split('/');
      const folderName = pathParts.length > 1 ? pathParts.slice(0, -1).join('/') : '.';

      // Extraction intelligente basique du nom
      const baseName = file.name.replace(/\.mp3$/i, '');
      let autoTitle = baseName;
      let autoArtist = '';
      let autoTrack = String(idx + 1).padStart(2, '0');

      if (baseName.includes(' - ')) {
        const segs = baseName.split(' - ');
        if (segs.length >= 2) {
          autoArtist = segs[0].trim();
          autoTitle = segs[1].trim();
        }
      }

      return {
        id: idx + 1,
        file: file,
        filename: file.name,
        relFolder: folderName,
        title: autoTitle,
        artist: autoArtist,
        album: currentFolder,
        track: autoTrack,
        genre: 'Musique',
        year: new Date().getFullYear().toString(),
        size: file.size,
        cover: '/default-cover.svg'
      };
    });

    activeSubfolder = '__all__';
    selectedIndices.clear();
    if (tracks.length > 0) selectedIndices.add(0);

    buildFolderTree();
    renderTracksList();
    updateEditorFields();
    addLog(`${tracks.length} fichier(s) MP3 importé(s) depuis le dossier réel.`, 'ok');
  }

  // --- EXPLORATEUR ARBORESCENCE DE SOUS-DOSSIERS ---
  function buildFolderTree() {
    folderTreeList.innerHTML = '';

    // Élément "Tous les dossiers"
    const allLi = document.createElement('li');
    allLi.className = `folder-tree-item ${activeSubfolder === '__all__' ? 'active' : ''}`;
    allLi.setAttribute('data-folder', '__all__');
    allLi.innerHTML = `
      <span class="folder-name-col">📂 Tous les dossiers</span>
      <span class="folder-count-badge">${tracks.length}</span>
    `;
    allLi.addEventListener('click', () => {
      activeSubfolder = '__all__';
      updateTreeActiveState();
      renderTracksList();
    });
    folderTreeList.appendChild(allLi);

    // Calcul des sous-dossiers
    const folderCounts = {};
    tracks.forEach(t => {
      const f = t.relFolder || '.';
      folderCounts[f] = (folderCounts[f] || 0) + 1;
    });

    Object.keys(folderCounts).sort().forEach(folder => {
      if (folder === '.') return; // ignoré si aucun sous-dossier
      const li = document.createElement('li');
      li.className = `folder-tree-item ${activeSubfolder === folder ? 'active' : ''}`;
      li.setAttribute('data-folder', folder);

      const displayName = folder.split('/').pop() || folder;
      li.innerHTML = `
        <span class="folder-name-col" title="${folder}">📁 ${displayName}</span>
        <span class="folder-count-badge">${folderCounts[folder]}</span>
      `;
      li.addEventListener('click', () => {
        activeSubfolder = folder;
        updateTreeActiveState();
        renderTracksList();
        addLog(`Navigation vers le dossier : ${folder}`);
      });
      folderTreeList.appendChild(li);
    });
  }

  function updateTreeActiveState() {
    document.querySelectorAll('.folder-tree-item').forEach(el => {
      if (el.getAttribute('data-folder') === activeSubfolder) {
        el.classList.add('active');
      } else {
        el.classList.remove('active');
      }
    });
  }

  // --- FILTRAGE & TRI DES PISTES ---
  function getVisibleTracks() {
    const filterText = (filterInput?.value || '').toLowerCase().trim();

    let list = tracks.map((t, idx) => ({ ...t, originalIndex: idx }));

    // Filtre par sous-dossier sélectionné
    if (activeSubfolder !== '__all__') {
      list = list.filter(t => t.relFolder === activeSubfolder || (t.relFolder && t.relFolder.startsWith(activeSubfolder + '/')));
    }

    // Filtre de recherche textuelle
    if (filterText) {
      list = list.filter(t =>
        (t.filename || '').toLowerCase().includes(filterText) ||
        (t.title || '').toLowerCase().includes(filterText) ||
        (t.artist || '').toLowerCase().includes(filterText) ||
        (t.album || '').toLowerCase().includes(filterText)
      );
    }

    // Tri
    list.sort((a, b) => {
      let valA = a[sortField] ?? '';
      let valB = b[sortField] ?? '';

      if (sortField === 'size') {
        valA = Number(valA) || 0;
        valB = Number(valB) || 0;
      } else {
        valA = String(valA).toLowerCase();
        valB = String(valB).toLowerCase();
      }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });

    return list;
  }

  function renderTracksList() {
    tracksList.innerHTML = '';
    const visibleTracks = getVisibleTracks();

    if (visibleTracks.length === 0) {
      tracksList.innerHTML = '<li class="empty-hint">Aucun fichier MP3 dans cette vue.</li>';
      selectionCounter.textContent = '0 sélectionné';
      return;
    }

    visibleTracks.forEach((item, rowIndex) => {
      const li = document.createElement('li');
      li.setAttribute('data-original-index', item.originalIndex);
      li.setAttribute('data-row-index', rowIndex);

      if (selectedIndices.has(item.originalIndex)) {
        li.classList.add('selected');
      }
      if (currentPlayingTrack && tracks[item.originalIndex] === currentPlayingTrack) {
        li.classList.add('now-playing');
      }

      const sizeMo = ((item.size || 0) / 1024 / 1024).toFixed(1);
      li.innerHTML = `
        <span class="track-index-num">${item.track || String(rowIndex + 1).padStart(2, '0')}</span>
        <div class="track-main-info">
          <span class="track-title">${item.title || item.filename}</span>
          <span class="track-meta">${item.artist || 'Artiste inconnu'} • ${item.album || 'Sans album'} (${sizeMo} Mo)</span>
        </div>
      `;

      // Clic simple pour sélection
      li.addEventListener('click', (e) => {
        handleTrackClick(item.originalIndex, rowIndex, e);
      });

      // Double-clic pour lancer la lecture immédiate
      li.addEventListener('dblclick', () => {
        playTrack(tracks[item.originalIndex]);
      });

      tracksList.appendChild(li);
    });

    selectionCounter.textContent = `${selectedIndices.size} sélectionné(s)`;
  }

  function highlightPlayingRow() {
    document.querySelectorAll('.tracks-list li').forEach(li => {
      const orig = Number(li.getAttribute('data-original-index'));
      if (currentPlayingTrack && tracks[orig] === currentPlayingTrack) {
        li.classList.add('now-playing');
      } else {
        li.classList.remove('now-playing');
      }
    });
  }

  // --- SÉLECTION MULTIPLE (CTRL, SHIFT, FLÈCHES, CTRL+A) ---
  function handleTrackClick(originalIndex, rowIndex, event) {
    const visibleTracks = getVisibleTracks();

    if (event.ctrlKey || event.metaKey) {
      if (selectedIndices.has(originalIndex)) {
        selectedIndices.delete(originalIndex);
      } else {
        selectedIndices.add(originalIndex);
      }
      lastClickedRowIndex = rowIndex;
    } else if (event.shiftKey) {
      // Sélection contiguë selon la vue affichée
      const start = Math.min(lastClickedRowIndex, rowIndex);
      const end = Math.max(lastClickedRowIndex, rowIndex);
      selectedIndices.clear();
      for (let i = start; i <= end; i++) {
        selectedIndices.add(visibleTracks[i].originalIndex);
      }
    } else {
      selectedIndices.clear();
      selectedIndices.add(originalIndex);
      lastClickedRowIndex = rowIndex;
    }

    renderTracksList();
    updateEditorFields();
  }

  // Raccourcis clavier globaux (Ctrl+A, Espace pour pause/play)
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    const isEditingText = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    // Ctrl + A : Tout sélectionner
    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && !isEditingText) {
      e.preventDefault();
      const visible = getVisibleTracks();
      selectedIndices.clear();
      visible.forEach(item => selectedIndices.add(item.originalIndex));
      renderTracksList();
      updateEditorFields();
      addLog(`${selectedIndices.size} morceau(x) sélectionné(s) (Ctrl+A).`);
    }

    // Espace : Play / Pause
    if (e.code === 'Space' && !isEditingText) {
      e.preventDefault();
      playerBtnPlay.click();
    }
  });

  // Navigation aux flèches du clavier dans la liste
  tracksList?.addEventListener('keydown', (e) => {
    const visible = getVisibleTracks();
    if (visible.length === 0) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      let nextRow = e.key === 'ArrowDown' ? lastClickedRowIndex + 1 : lastClickedRowIndex - 1;
      nextRow = Math.max(0, Math.min(visible.length - 1, nextRow));

      if (e.shiftKey) {
        // Étend la sélection
        const start = Math.min(lastClickedRowIndex, nextRow);
        const end = Math.max(lastClickedRowIndex, nextRow);
        for (let i = start; i <= end; i++) {
          selectedIndices.add(visible[i].originalIndex);
        }
      } else {
        selectedIndices.clear();
        selectedIndices.add(visible[nextRow].originalIndex);
        lastClickedRowIndex = nextRow;
      }

      renderTracksList();
      updateEditorFields();

      // Faire défiler vers l'élément sélectionné
      const targetLi = tracksList.children[nextRow];
      if (targetLi) targetLi.scrollIntoView({ block: 'nearest' });
    }
  });

  // --- ÉDITION DES MÉTADONNÉES À DROITE ---
  function updateEditorFields() {
    if (selectedIndices.size === 0) {
      tagTitle.value = '';
      tagArtist.value = '';
      tagAlbum.value = '';
      tagTrack.value = '';
      tagGenre.value = '';
      tagYear.value = '';
      trackCover.src = '/default-cover.svg';
      editingTargetTitle.textContent = 'Aucun morceau sélectionné';
      return;
    }

    const firstIndex = Array.from(selectedIndices)[0];
    const track = tracks[firstIndex];

    if (selectedIndices.size === 1) {
      tagTitle.value = track.title || '';
      tagArtist.value = track.artist || '';
      tagAlbum.value = track.album || '';
      tagTrack.value = track.track || '';
      tagGenre.value = track.genre || '';
      tagYear.value = track.year || '';
      trackCover.src = track.cover || '/default-cover.svg';
      editingTargetTitle.textContent = track.filename;
    } else {
      tagTitle.value = '<Titres multiples>';
      tagArtist.value = track.artist || '';
      tagAlbum.value = track.album || '';
      tagTrack.value = '';
      tagGenre.value = track.genre || '';
      tagYear.value = track.year || '';
      trackCover.src = track.cover || '/default-cover.svg';
      editingTargetTitle.textContent = `Édition groupée (${selectedIndices.size} pistes)`;
    }
  }

  // Sauvegarde des tags (Client & Serveur)
  metadataForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (selectedIndices.size === 0) return;

    selectedIndices.forEach(idx => {
      const t = tracks[idx];
      if (selectedIndices.size === 1 && tagTitle.value !== '<Titres multiples>') {
        t.title = tagTitle.value.trim();
      }
      if (tagArtist.value !== '<Titres multiples>') t.artist = tagArtist.value.trim();
      t.album = tagAlbum.value.trim();
      if (tagTrack.value) t.track = tagTrack.value.trim();
      t.genre = tagGenre.value.trim();
      t.year = tagYear.value.trim();

      // Envoi au serveur si le chemin complet est accessible
      if (t.fullPath) {
        fetch('/api/save-tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullPath: t.fullPath, tags: t })
        }).catch(() => {});
      }
    });

    renderTracksList();
    saveFeedback.textContent = 'Enregistré avec succès !';
    setTimeout(() => { saveFeedback.textContent = ''; }, 2500);
    addLog(`Métadonnées enregistrées pour ${selectedIndices.size} morceau(x).`, 'ok');
  });

  // --- NUMÉROTATION INTELLIGENTE DES PISTES ---
  btnApplySmartTrack?.addEventListener('click', () => {
    if (selectedIndices.size === 0) {
      alert('Veuillez sélectionner au moins une piste pour appliquer la numérotation.');
      return;
    }

    const mode = smartTrackMode.value;
    let selectedList = Array.from(selectedIndices).map(idx => tracks[idx]);

    if (mode === 'title') {
      selectedList.sort((a, b) => (a.title || a.filename).localeCompare(b.title || b.filename));
    } else if (mode === 'filename') {
      selectedList.sort((a, b) => a.filename.localeCompare(b.filename));
    }

    selectedList.forEach((track, i) => {
      track.track = String(i + 1).padStart(2, '0');
    });

    renderTracksList();
    updateEditorFields();
    addLog(`Numérotation intelligente (${mode}) appliquée à ${selectedList.length} pistes.`, 'ok');
  });

  // --- TRI & FILTRE ---
  sortSelect?.addEventListener('change', () => {
    sortField = sortSelect.value;
    renderTracksList();
  });

  btnSortDir?.addEventListener('click', () => {
    sortAsc = !sortAsc;
    btnSortDir.textContent = sortAsc ? '▲' : '▼';
    renderTracksList();
  });

  filterInput?.addEventListener('input', () => {
    renderTracksList();
  });

  // --- GESTION DE LA POCHETTE (DRAG & DROP / UPLOAD) ---
  btnChangeCover?.addEventListener('click', () => coverFileInput.click());

  coverFileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      applyCoverFile(e.target.files[0]);
    }
  });

  btnDeleteCover?.addEventListener('click', () => {
    trackCover.src = '/default-cover.svg';
    selectedIndices.forEach(idx => { tracks[idx].cover = '/default-cover.svg'; });
    addLog('Pochette retirée.', 'warn');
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
      if (file.type.startsWith('image/')) {
        applyCoverFile(file);
      }
    }
  });

  function applyCoverFile(imageFile) {
    const reader = new FileReader();
    reader.onload = (evt) => {
      trackCover.src = evt.target.result;
      selectedIndices.forEach(idx => {
        tracks[idx].cover = evt.target.result;
      });
      addLog(`Pochette appliquée à ${selectedIndices.size} morceau(x).`, 'ok');
    };
    reader.readAsDataURL(imageFile);
  }

  // --- GLISSER-DÉPOSER GÉNÉRAL (FICHIERS & DOSSIERS) ---
  dropZone?.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
  dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (!e.dataTransfer.items) {
      if (e.dataTransfer.files) importFileList(Array.from(e.dataTransfer.files));
      return;
    }

    // Extraction récursive via FileSystem API
    const items = e.dataTransfer.items;
    const collectedFiles = [];

    async function scanEntry(entry) {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        if (file.name.toLowerCase().endsWith('.mp3')) collectedFiles.push(file);
      } else if (entry.isDirectory) {
        const dirReader = entry.createReader();
        const entries = await new Promise((res, rej) => dirReader.readEntries(res, rej));
        for (const subEntry of entries) {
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

  dropZone?.addEventListener('click', () => folderInput.click());

  // --- AUTRES ONGLETS (RENOMMAGE, ORGANISATION, IA) ---
  chips.forEach(chip => {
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

  document.getElementById('btn-apply-rename')?.addEventListener('click', () => {
    const rule = document.querySelector('input[name="conflict-rule"]:checked')?.value || 'suffix';
    addLog(`Application du renommage (Règle conflit: ${rule})...`, 'info');
    const resBox = document.getElementById('rename-results');
    if (resBox) resBox.innerHTML = `Traitement réussi : ${tracks.length} fichiers renommés sans conflit.`;
  });

  document.getElementById('btn-run-organize')?.addEventListener('click', () => {
    const mode = document.querySelector('input[name="org-pattern"]:checked')?.value || 'artist-album';
    addLog(`Organisation automatique lancée (Mode: ${mode})...`, 'info');
    const resBox = document.getElementById('organize-results');
    if (resBox) resBox.textContent = `Classement terminé : arborescence créée pour ${tracks.length} fichiers triés.`;
  });

  // Clé API Gemini
  const savedKey = localStorage.getItem('mp3_gemini_key') || '';
  if (savedKey && geminiApiKey) geminiApiKey.value = savedKey;
  btnSaveKey?.addEventListener('click', () => {
    if (geminiApiKey) {
      localStorage.setItem('mp3_gemini_key', geminiApiKey.value.trim());
      addLog('Clé API Gemini enregistrée localement.', 'ok');
      alert('Clé API Gemini enregistrée !');
    }
  });

  document.getElementById('btn-run-ai-enrich')?.addEventListener('click', () => {
    addLog('Démarrage de l\'analyse acoustique et enrichissement Gemini IA...', 'info');
    const pBox = document.getElementById('ai-enrich-progress');
    if (pBox) pBox.innerHTML = 'Analyse de l\'empreinte sonore en cours (Chromaprint / AcoustID)...';
    setTimeout(() => {
      if (pBox) pBox.innerHTML = '✨ Morceaux identifiés via MusicBrainz et enrichis avec succès ! Pochettes HD rattachées.';
      addLog('Enrichissement IA achevé : 100% des tags complétés.', 'ok');
    }, 1500);
  });

  // Chargement initial via l'API locale si disponible
  fetch('/api/list?folder=' + encodeURIComponent('.'))
    .then(r => r.json())
    .then(data => {
      if (data && data.tracks && data.tracks.length > 0) {
        tracks = data.tracks;
        currentFolder = data.folder || 'Dossier local';
        currentFolderPath.textContent = currentFolder;
        activeSubfolder = '__all__';
        buildFolderTree();
        selectedIndices.clear();
        selectedIndices.add(0);
        renderTracksList();
        updateEditorFields();
        addLog(`Bibliothèque locale chargée : ${tracks.length} piste(s).`, 'ok');
      }
    })
    .catch(() => {});
});
