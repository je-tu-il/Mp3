const fsp = require('node:fs/promises');
const zlib = require('node:zlib');
const id3Core = require('../public/id3-core');

const PARSE_OPTIONS = {
  inflate: (buf) => zlib.inflateSync(buf)
};

async function readTagSlices(filePath) {
  const handle = await fsp.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const head = Buffer.alloc(Math.min(10, stat.size));
    if (head.length > 0) {
      await handle.read(head, 0, head.length, 0);
    }

    const headerInfo = id3Core.parseHeaderInfo(head);
    let tagBuffer = Buffer.alloc(0);
    if (headerInfo) {
      const readLen = Math.min(headerInfo.totalSize, stat.size);
      tagBuffer = Buffer.alloc(readLen);
      await handle.read(tagBuffer, 0, readLen, 0);
    }

    let tailBytes = null;
    if (stat.size >= 128) {
      tailBytes = Buffer.alloc(128);
      await handle.read(tailBytes, 0, 128, stat.size - 128);
    }

    return { stat, headerInfo, tagBuffer, tailBytes };
  } finally {
    await handle.close();
  }
}

async function readMp3Metadata(filePath) {
  const { stat, headerInfo, tagBuffer, tailBytes } = await readTagSlices(filePath);
  const parsed = id3Core.parseId3FromBuffer(tagBuffer, {
    ...PARSE_OPTIONS,
    tailBytes: headerInfo ? null : tailBytes
  });

  // If ID3v2 existed only for cover/empty frames and all text tags are empty, check ID3v1 text tags
  if (
    headerInfo &&
    tailBytes &&
    !parsed.title &&
    !parsed.artist &&
    !parsed.album &&
    !parsed.track &&
    !parsed.genre &&
    !parsed.year
  ) {
    const v1 = id3Core.parseId3FromBuffer(Buffer.alloc(0), { tailBytes });
    parsed.title = v1.title;
    parsed.artist = v1.artist;
    parsed.album = v1.album;
    parsed.track = v1.track;
    parsed.genre = v1.genre;
    parsed.year = v1.year;
  }

  return {
    title: parsed.title,
    artist: parsed.artist,
    album: parsed.album,
    track: parsed.track,
    genre: parsed.genre,
    year: parsed.year,
    hasCover: Boolean(parsed.picture),
    coverMime: parsed.picture ? parsed.picture.mime : null,
    coverHash: parsed.picture ? parsed.picture.hash : 'none',
    size: stat.size,
    mtimeMs: Math.trunc(stat.mtimeMs)
  };
}

async function readMp3Cover(filePath) {
  const { headerInfo, tagBuffer } = await readTagSlices(filePath);
  if (!headerInfo || tagBuffer.length === 0) return null;
  const parsed = id3Core.parseId3FromBuffer(tagBuffer, PARSE_OPTIONS);
  return parsed.picture || null;
}

async function updateMp3Tags(filePath, updates = {}) {
  const original = await fsp.readFile(filePath);
  const normalizedUpdates = { ...updates };

  if (normalizedUpdates.coverAction === 'set' && normalizedUpdates.coverDataUrl && !normalizedUpdates.coverData) {
    const decoded = id3Core.decodeDataUrl(normalizedUpdates.coverDataUrl);
    if (!decoded) {
      throw new Error('Image de pochette invalide.');
    }
    normalizedUpdates.coverData = decoded.data;
    normalizedUpdates.coverMime = decoded.mime;
  }

  const nextBytes = id3Core.buildId3v23TagAndReplace(original, normalizedUpdates, PARSE_OPTIONS);
  await fsp.writeFile(filePath, nextBytes);
  return readMp3Metadata(filePath);
}

module.exports = {
  readMp3Metadata,
  readMp3Cover,
  updateMp3Tags
};
