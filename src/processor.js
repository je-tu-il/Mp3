const fs = require('node:fs/promises');
const path = require('node:path');
const NodeID3 = require('node-id3');

const DEFAULT_RULES = Object.freeze({
  rename: '%titre% - %album%',
  genre: 'Classique',
  removeYear: true
});

function renderTemplate(template, tags) {
  const values = {
    titre: tags.title || 'Sans titre',
    album: tags.album || 'Sans album',
    artiste: tags.artist || 'Artiste inconnu',
    annee: tags.year || ''
  };

  return template.replace(/%([a-z]+)%/gi, (_, key) => values[key.toLowerCase()] ?? '');
}

function safeFileName(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/[. ]+$/, '').trim();
}

async function uniqueTarget(sourcePath, desiredPath) {
  if (sourcePath.toLowerCase() === desiredPath.toLowerCase()) return desiredPath;
  try {
    await fs.access(desiredPath);
  } catch {
    return desiredPath;
  }

  const extension = path.extname(desiredPath);
  const stem = path.basename(desiredPath, extension);
  const directory = path.dirname(desiredPath);
  let counter = 2;
  while (true) {
    const candidate = path.join(directory, `${stem} (${counter})${extension}`);
    try {
      await fs.access(candidate);
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

async function listMp3Files(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === '.mp3')
    .map((entry) => path.join(directory, entry.name));
}

async function processFile(filePath, rules) {
  const tags = NodeID3.read(filePath) || {};
  const nextTags = {};

  if (rules.genre) nextTags.genre = rules.genre;
  if (rules.removeYear) {
    nextTags.year = null;
    nextTags.date = null;
  }

  const written = NodeID3.update(nextTags, filePath);
  if (!written) throw new Error('Ecriture des tags impossible');

  let finalPath = filePath;
  if (rules.rename) {
    const baseName = safeFileName(renderTemplate(rules.rename, tags)) || 'piste';
    finalPath = await uniqueTarget(filePath, path.join(path.dirname(filePath), `${baseName}.mp3`));
    if (finalPath !== filePath) await fs.rename(filePath, finalPath);
  }

  return {
    source: path.basename(filePath),
    target: path.basename(finalPath),
    title: tags.title || '',
    status: 'ok'
  };
}

async function processDirectory(directory, requestedRules = {}) {
  const rules = { ...DEFAULT_RULES };
  for (const [key, value] of Object.entries(requestedRules)) {
    if (value !== undefined) rules[key] = value;
  }
  const files = await listMp3Files(directory);
  const results = [];

  for (const filePath of files) {
    try {
      results.push(await processFile(filePath, rules));
    } catch (error) {
      results.push({ source: path.basename(filePath), status: 'error', error: error.message });
    }
  }

  return {
    directory: path.resolve(directory),
    rules,
    total: files.length,
    succeeded: results.filter((result) => result.status === 'ok').length,
    failed: results.filter((result) => result.status === 'error').length,
    results
  };
}

module.exports = { DEFAULT_RULES, processDirectory, processFile, renderTemplate };