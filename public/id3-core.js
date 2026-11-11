(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ID3Core = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ID3V1_GENRES = [
    'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop',
    'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae',
    'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks',
    'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion',
    'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip',
    'Gospel', 'Noise', 'AlternRock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative',
    'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave',
    'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock',
    'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle',
    'Native American', 'Cabaret', 'New Wave', 'Psychadelic', 'Rave', 'Showtunes',
    'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro',
    'Musical', 'Rock & Roll', 'Hard Rock', 'Folk', 'Folk-Rock', 'National Folk',
    'Swing', 'Fast Fusion', 'Bebob', 'Latin', 'Revival', 'Celtic', 'Bluegrass',
    'Avantgarde', 'Gothic Rock', 'Progressive Rock', 'Psychedelic Rock', 'Symphonic Rock',
    'Slow Rock', 'Big Band', 'Chorus', 'Easy Listening', 'Acoustic', 'Humour',
    'Speech', 'Chanson', 'Opera', 'Chamber Music', 'Sonata', 'Symphony', 'Booty Bass',
    'Primus', 'Porn Groove', 'Satire', 'Slow Jam', 'Club', 'Tango', 'Samba',
    'Folklore', 'Ballad', 'Power Ballad', 'Rhythmic Soul', 'Freestyle', 'Duet',
    'Punk Rock', 'Drum Solo', 'A capella', 'Euro-House', 'Dance Hall', 'Goa',
    'Drum & Bass', 'Club-House', 'Hardcore', 'Terror', 'Indie', 'BritPop',
    'Negerpunk', 'Polsk Punk', 'Beat', 'Christian Gangsta Rap', 'Heavy Metal',
    'Black Metal', 'Crossover', 'Contemporary Christian', 'Christian Rock', 'Merengue',
    'Salsa', 'Thrash Metal', 'Anime', 'JPop', 'Synthpop', 'Abstract', 'Art Rock',
    'Baroque', 'Bhangra', 'Big Beat', 'Breakbeat', 'Chillout', 'Downtempo', 'Dub',
    'EBM', 'Eclectic', 'Electro', 'Electroclash', 'Emo', 'Experimental', 'Garage',
    'Global', 'IDM', 'Illbient', 'Industro-Goth', 'Jam Band', 'Krautrock',
    'Leftfield', 'Lounge', 'Math Rock', 'New Romantic', 'Nu-Breakz', 'Post-Punk',
    'Post-Rock', 'Psytrance', 'Shoegaze', 'Space Rock', 'Trop Rock', 'World Music',
    'Neoclassical', 'Audiobook', 'Audio Theatre', 'Neue Deutsche Welle', 'Podcast',
    'Indie Rock', 'G-Funk', 'Dubstep', 'Garage Rock', 'Psybient'
  ];

  const decUtf8 = new TextDecoder('utf-8');
  const decLatin1 = new TextDecoder('iso-8859-1');
  const decUtf16Le = new TextDecoder('utf-16le');
  const decUtf16Be = new TextDecoder('utf-16be');
  const encUtf8 = new TextEncoder();

  function toUint8(input) {
    if (!input) return new Uint8Array(0);
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    return new Uint8Array(0);
  }

  function decodeSynchsafe32(bytes, offset) {
    return (
      ((bytes[offset] & 0x7f) << 21) |
      ((bytes[offset + 1] & 0x7f) << 14) |
      ((bytes[offset + 2] & 0x7f) << 7) |
      (bytes[offset + 3] & 0x7f)
    ) >>> 0;
  }

  function encodeSynchsafe32(value) {
    return new Uint8Array([
      (value >>> 21) & 0x7f,
      (value >>> 14) & 0x7f,
      (value >>> 7) & 0x7f,
      value & 0x7f
    ]);
  }

  function readUint32BE(bytes, offset) {
    return (
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>> 0
    );
  }

  function writeUint32BE(value) {
    return new Uint8Array([
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff
    ]);
  }

  function readUint24BE(bytes, offset) {
    return ((bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2]) >>> 0;
  }

  function readAscii(bytes, start, end) {
    let out = '';
    for (let i = start; i < end && i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }

  function writeAscii(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      out[i] = str.charCodeAt(i) & 0xff;
    }
    return out;
  }

  function encodeUtf16LeWithBom(str) {
    const text = String(str ?? '');
    const out = new Uint8Array(2 + text.length * 2);
    out[0] = 0xff;
    out[1] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      out[2 + i * 2] = code & 0xff;
      out[2 + i * 2 + 1] = (code >> 8) & 0xff;
    }
    return out;
  }

  function concatUint8(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  function deunsynchronise(bytes) {
    const out = new Uint8Array(bytes.length);
    let writeIdx = 0;
    for (let i = 0; i < bytes.length; i++) {
      out[writeIdx++] = bytes[i];
      if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
        i += 1;
      }
    }
    return out.subarray(0, writeIdx);
  }

  function detectImageMime(bytes) {
    if (!bytes || bytes.length < 4) return null;
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
      return 'image/png';
    }
    // GIF: GIF87a / GIF89a
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
      return 'image/gif';
    }
    // WebP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
    // BMP: BM
    if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 18) {
      return 'image/bmp';
    }
    return null;
  }

  function normalizeImageMime(rawMime, bytes) {
    const sniffed = detectImageMime(bytes);
    if (sniffed) return sniffed;

    const clean = String(rawMime || '').split(';')[0].trim().toLowerCase();
    if (clean === '-->') return '-->';
    if (clean === 'jpg' || clean === 'jpeg' || clean === 'image/jpg' || clean === 'image/pjpeg' || clean === 'image/jpeg') {
      return 'image/jpeg';
    }
    if (clean === 'png' || clean === 'image/png' || clean === 'image/x-png') {
      return 'image/png';
    }
    if (clean === 'gif' || clean === 'image/gif') {
      return 'image/gif';
    }
    if (clean === 'webp' || clean === 'image/webp') {
      return 'image/webp';
    }
    if (clean === 'bmp' || clean === 'image/bmp') {
      return 'image/bmp';
    }
    if (clean.startsWith('image/')) {
      return clean;
    }
    return 'image/jpeg';
  }

  function findImageMagicOffset(bytes, startOffset = 0, maxScan = 512) {
    const limit = Math.min(bytes.length - 4, startOffset + maxScan);
    for (let i = Math.max(0, startOffset); i <= limit; i++) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
        return i;
      }
      if (
        i + 8 <= bytes.length &&
        bytes[i] === 0x89 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x4e && bytes[i + 3] === 0x47 &&
        bytes[i + 4] === 0x0d && bytes[i + 5] === 0x0a && bytes[i + 6] === 0x1a && bytes[i + 7] === 0x0a
      ) {
        return i;
      }
      if (bytes[i] === 0x47 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0x46 && bytes[i + 3] === 0x38) {
        return i;
      }
      if (
        i + 12 <= bytes.length &&
        bytes[i] === 0x52 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0x46 && bytes[i + 3] === 0x46 &&
        bytes[i + 8] === 0x57 && bytes[i + 9] === 0x45 && bytes[i + 10] === 0x42 && bytes[i + 11] === 0x50
      ) {
        return i;
      }
    }
    return -1;
  }

  function fnv1aHex(bytes) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  function computeCoverHash(mime, data) {
    if (!data || data.length === 0) return 'none';
    return `${mime}:${data.length}:${fnv1aHex(data)}`;
  }

  function decodeEncodedBytes(bytes, encoding) {
    if (!bytes || bytes.length === 0) return '';
    if (encoding === 1) {
      if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        return decUtf16Le.decode(bytes.subarray(2));
      }
      if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        return decUtf16Be.decode(bytes.subarray(2));
      }
      return decUtf16Le.decode(bytes);
    }
    if (encoding === 2) {
      if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        return decUtf16Be.decode(bytes.subarray(2));
      }
      return decUtf16Be.decode(bytes);
    }
    if (encoding === 3) {
      return decUtf8.decode(bytes);
    }
    return decLatin1.decode(bytes);
  }

  function decodeTextFrame(body) {
    if (!body || body.length === 0) return '';
    const enc = body[0];
    let textBytes;
    let effectiveEnc = enc;
    if (enc <= 3) {
      textBytes = body.subarray(1);
    } else {
      // Tagger omitted encoding byte
      effectiveEnc = 0;
      textBytes = body;
    }

    const raw = decodeEncodedBytes(textBytes, effectiveEnc);
    // ID3v2.4 may separate multi-values with NUL
    const parts = raw.split('\0').map((s) => s.trim()).filter(Boolean);
    return parts.join(' / ');
  }

  function cleanGenre(raw) {
    if (!raw) return '';
    let value = String(raw).trim();
    // Handle ID3v2 "(17)" or "(17)Rock" or pure numeric "17"
    const parenMatch = value.match(/^\((\d+)\)(.*)$/);
    if (parenMatch) {
      const idx = Number(parenMatch[1]);
      const suffix = parenMatch[2].trim();
      if (suffix) return suffix;
      if (ID3V1_GENRES[idx]) return ID3V1_GENRES[idx];
    }
    if (/^\d{1,3}$/.test(value)) {
      const idx = Number(value);
      if (ID3V1_GENRES[idx]) return ID3V1_GENRES[idx];
    }
    if (value === '(RX)') return 'Remix';
    if (value === '(CR)') return 'Cover';
    return value;
  }

  function normalizeYear(raw) {
    if (!raw) return '';
    const str = String(raw).trim();
    const match = str.match(/^(\d{4})(?:[-/T]|$)/);
    return match ? match[1] : str;
  }

  function isValidFrameId(bytes, offset, version) {
    const len = version === 2 ? 3 : 4;
    if (offset + len > bytes.length) return false;
    for (let i = 0; i < len; i++) {
      const ch = bytes[offset + i];
      const ok = (ch >= 0x41 && ch <= 0x5a) || (ch >= 0x30 && ch <= 0x39);
      if (!ok) return false;
    }
    return true;
  }

  function isValidV24FrameAt(body, offset, depth = 2) {
    if (offset === body.length) return true;
    if (offset > body.length) return false;
    if (body[offset] === 0x00) {
      const checkEnd = Math.min(body.length, offset + 8);
      for (let i = offset; i < checkEnd; i++) {
        if (body[i] !== 0x00) return false;
      }
      return true;
    }
    if (offset + 10 > body.length) return false;
    if (!isValidFrameId(body, offset, 4)) return false;

    const synchSize = decodeSynchsafe32(body, offset + 4);
    const rawSize = readUint32BE(body, offset + 4);
    const trySizes = synchSize === rawSize ? [synchSize] : [synchSize, rawSize];

    for (const s of trySizes) {
      if (s > 0 && offset + 10 + s <= body.length) {
        if (depth <= 1 || isValidV24FrameAt(body, offset + 10 + s, depth - 1)) {
          return true;
        }
      }
    }
    return false;
  }

  function parseHeaderInfo(input) {
    const bytes = toUint8(input);
    if (bytes.length < 10) return null;
    if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // "ID3"
    const version = bytes[3];
    const revision = bytes[4];
    if ((version !== 2 && version !== 3 && version !== 4) || revision === 0xff) return null;
    if (((bytes[6] | bytes[7] | bytes[8] | bytes[9]) & 0x80) !== 0) return null;

    const flags = bytes[5];
    const tagSize = decodeSynchsafe32(bytes, 6);
    const hasFooter = version === 4 && (flags & 0x10) !== 0;
    return {
      version,
      revision,
      flags,
      unsynchronisation: (flags & 0x80) !== 0,
      extendedHeader: version >= 3 && (flags & 0x40) !== 0,
      hasFooter,
      tagSize,
      totalSize: 10 + tagSize + (hasFooter ? 10 : 0)
    };
  }

  function findNullTerminator(bytes, start, isUtf16) {
    if (isUtf16) {
      for (let i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0x00 && bytes[i + 1] === 0x00) {
          return { end: i, next: i + 2 };
        }
      }
      return null;
    }
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0x00) {
        return { end: i, next: i + 1 };
      }
    }
    return null;
  }

  function parseApicFrame(rawBody, version, frameUnsync, tagUnsync) {
    let body = rawBody;
    if (frameUnsync) {
      body = deunsynchronise(body);
    }
    if (!body || body.length < 6) return null;

    const encoding = body[0];
    let rawMime = '';
    let pictureType = 3;
    let descStart = 0;

    if (version === 2) {
      rawMime = readAscii(body, 1, 4).replace(/\0/g, '').trim();
      pictureType = body[4];
      descStart = 5;
    } else {
      const mimeTerm = findNullTerminator(body, 1, false);
      if (!mimeTerm) return null;
      rawMime = readAscii(body, 1, mimeTerm.end).trim();
      if (mimeTerm.next >= body.length) return null;
      pictureType = body[mimeTerm.next];
      descStart = mimeTerm.next + 1;
    }

    if (rawMime === '-->') {
      return null;
    }

    const isUtf16 = encoding === 1 || encoding === 2;
    let description = '';
    let imageStart = descStart;
    const descTerm = findNullTerminator(body, descStart, isUtf16);
    if (descTerm) {
      description = decodeEncodedBytes(body.subarray(descStart, descTerm.end), encoding).replace(/\0/g, '').trim();
      imageStart = descTerm.next;
    }

    let imageBytes = body.subarray(imageStart);
    let sniffed = detectImageMime(imageBytes);

    // Fallback 1: broken UTF-16 null terminator / misaligned description
    if (!sniffed) {
      const magicOffset = findImageMagicOffset(body, descStart, 512);
      if (magicOffset !== -1) {
        imageBytes = body.subarray(magicOffset);
        sniffed = detectImageMime(imageBytes);
      }
    }

    // Fallback 2: broken encoder set tag-level unsync in v2.4 without frame-level flag
    if (!sniffed && !frameUnsync && tagUnsync) {
      const deunsynced = deunsynchronise(rawBody);
      if (deunsynced.length !== rawBody.length) {
        return parseApicFrame(deunsynced, version, false, false);
      }
    }

    if (!sniffed && !imageBytes.length) return null;
    if (!sniffed && imageBytes.length < 16) return null;

    // Copy to standalone Uint8Array so parent MP3 buffer can be GC'd
    const data = new Uint8Array(imageBytes);
    const mime = normalizeImageMime(rawMime, data);
    if (mime === '-->') return null;

    return {
      mime,
      pictureType,
      description,
      data,
      hash: computeCoverHash(mime, data)
    };
  }

  function selectBestPicture(pictures) {
    if (!pictures || pictures.length === 0) return null;
    let best = null;
    let bestScore = -1;
    for (const pic of pictures) {
      if (!pic || !pic.data || pic.data.length < 16) continue;
      let score = 0;
      if (pic.pictureType === 3) score += 1000; // Front cover
      else if (pic.pictureType === 0) score += 500; // Other
      else if (pic.pictureType === 6 || pic.pictureType === 4) score += 200; // Media / Back cover
      else score += 100;
      if (detectImageMime(pic.data)) score += 50;
      score += Math.min(49, pic.data.length / 1000000);
      if (score > bestScore) {
        bestScore = score;
        best = pic;
      }
    }
    return best;
  }

  function parseId3v1(tailBytes) {
    if (!tailBytes || tailBytes.length < 128) return null;
    const start = tailBytes.length - 128;
    if (tailBytes[start] !== 0x54 || tailBytes[start + 1] !== 0x41 || tailBytes[start + 2] !== 0x47) {
      return null; // "TAG"
    }
    const readStr = (s, e) => decLatin1.decode(tailBytes.subarray(start + s, start + e)).replace(/\0+$/g, '').trim();
    const title = readStr(3, 33);
    const artist = readStr(33, 63);
    const album = readStr(63, 93);
    const year = readStr(93, 97);
    let track = '';
    if (tailBytes[start + 125] === 0 && tailBytes[start + 126] !== 0) {
      track = String(tailBytes[start + 126]);
    }
    const genreIdx = tailBytes[start + 127];
    const genre = ID3V1_GENRES[genreIdx] || '';
    return { title, artist, album, track, genre, year };
  }

  function parseId3v2Frames(bytes, header, options = {}) {
    const tagEnd = Math.min(bytes.length, 10 + header.tagSize);
    let body = bytes.subarray(10, tagEnd);

    // ID3v2.3 tag-level unsynchronisation applies to entire tag body
    if (header.version === 3 && header.unsynchronisation) {
      body = deunsynchronise(body);
    }

    let pos = 0;
    if (header.extendedHeader && body.length >= 4) {
      if (header.version === 3) {
        const extSize = readUint32BE(body, 0);
        pos += 4 + extSize;
      } else if (header.version === 4) {
        const extSize = decodeSynchsafe32(body, 0);
        pos += extSize;
      }
    }

    const frameHeaderSize = header.version === 2 ? 6 : 10;
    const frames = [];

    while (pos + frameHeaderSize <= body.length) {
      if (body[pos] === 0x00) break; // Padding reached
      if (!isValidFrameId(body, pos, header.version)) break;

      const id = readAscii(body, pos, pos + (header.version === 2 ? 3 : 4));
      let size = 0;
      let flags1 = 0;
      let flags2 = 0;

      if (header.version === 2) {
        size = readUint24BE(body, pos + 3);
      } else if (header.version === 3) {
        size = readUint32BE(body, pos + 4);
        flags1 = body[pos + 8];
        flags2 = body[pos + 9];
      } else {
        // ID3v2.4: normally synchsafe, but iTunes & older encoders sometimes wrote uint32BE
        const b4 = body[pos + 4];
        const b5 = body[pos + 5];
        const b6 = body[pos + 6];
        const b7 = body[pos + 7];
        const synchSize = decodeSynchsafe32(body, pos + 4);
        const rawSize = readUint32BE(body, pos + 4);

        if ((b4 | b5 | b6 | b7) & 0x80) {
          size = rawSize;
        } else if (synchSize !== rawSize) {
          const synchNext = pos + 10 + synchSize;
          const rawNext = pos + 10 + rawSize;
          const synchValid = isValidV24FrameAt(body, synchNext, 2);
          const rawValid = isValidV24FrameAt(body, rawNext, 2);
          size = !synchValid && rawValid ? rawSize : synchSize;
        } else {
          size = synchSize;
        }

        flags1 = body[pos + 8];
        flags2 = body[pos + 9];
      }

      if (size <= 0 || pos + frameHeaderSize + size > body.length) {
        break;
      }

      let frameBody = body.subarray(pos + frameHeaderSize, pos + frameHeaderSize + size);
      let compressed = false;
      let encrypted = false;
      let frameUnsync = false;

      if (header.version === 3) {
        compressed = (flags2 & 0x80) !== 0;
        encrypted = (flags2 & 0x40) !== 0;
        const grouping = (flags2 & 0x20) !== 0;
        if (compressed && frameBody.length >= 4) frameBody = frameBody.subarray(4);
        if (encrypted && frameBody.length >= 1) frameBody = frameBody.subarray(1);
        if (grouping && frameBody.length >= 1) frameBody = frameBody.subarray(1);
      } else if (header.version === 4) {
        const grouping = (flags2 & 0x40) !== 0;
        compressed = (flags2 & 0x08) !== 0;
        encrypted = (flags2 & 0x04) !== 0;
        frameUnsync = (flags2 & 0x02) !== 0;
        const dataLenInd = (flags2 & 0x01) !== 0;
        if (grouping && frameBody.length >= 1) frameBody = frameBody.subarray(1);
        if (dataLenInd && frameBody.length >= 4) frameBody = frameBody.subarray(4);
      }

      if (compressed && typeof options.inflate === 'function') {
        try {
          frameBody = toUint8(options.inflate(frameBody));
        } catch (_) {
          encrypted = true; // treat unreadable compressed frame as skipped
        }
      } else if (compressed) {
        encrypted = true;
      }

      if (!encrypted) {
        frames.push({ id, flags1, flags2, frameUnsync, body: frameBody });
      }

      pos += frameHeaderSize + size;
    }

    return frames;
  }

  function parseId3FromBuffer(input, options = {}) {
    const bytes = toUint8(input);
    const header = parseHeaderInfo(bytes);

    let title = '';
    let artist = '';
    let albumArtist = '';
    let album = '';
    let track = '';
    let genre = '';
    let year = '';
    let recordingTime = '';
    let origTime = '';
    const pictures = [];
    let rawFrames = [];

    if (header) {
      rawFrames = parseId3v2Frames(bytes, header, options);
      for (const frame of rawFrames) {
        const id = frame.id;
        if (id === 'TIT2' || id === 'TT2') title = decodeTextFrame(frame.body);
        else if (id === 'TPE1' || id === 'TP1') artist = decodeTextFrame(frame.body);
        else if (id === 'TPE2' || id === 'TP2') albumArtist = decodeTextFrame(frame.body);
        else if (id === 'TALB' || id === 'TAL') album = decodeTextFrame(frame.body);
        else if (id === 'TRCK' || id === 'TRK') track = decodeTextFrame(frame.body);
        else if (id === 'TCON' || id === 'TCO') genre = cleanGenre(decodeTextFrame(frame.body));
        else if (id === 'TYER' || id === 'TYE') year = normalizeYear(decodeTextFrame(frame.body));
        else if (id === 'TDRC') recordingTime = normalizeYear(decodeTextFrame(frame.body));
        else if (id === 'TDOR' || id === 'TORY' || id === 'TOR') origTime = normalizeYear(decodeTextFrame(frame.body));
        else if (id === 'APIC' || id === 'PIC') {
          const pic = parseApicFrame(frame.body, header.version, frame.frameUnsync, header.unsynchronisation);
          if (pic) pictures.push(pic);
        }
      }

      if (!artist && albumArtist) artist = albumArtist;
      if (!year) year = recordingTime || origTime || '';
    } else if (options.tailBytes || bytes.length >= 128) {
      const v1 = parseId3v1(options.tailBytes ? toUint8(options.tailBytes) : bytes);
      if (v1) {
        title = v1.title;
        artist = v1.artist;
        album = v1.album;
        track = v1.track;
        genre = v1.genre;
        year = v1.year;
      }
    }

    const bestPicture = selectBestPicture(pictures);

    return {
      hasId3v2: Boolean(header),
      version: header ? header.version : 0,
      audioOffset: header ? Math.min(bytes.length, header.totalSize) : 0,
      title,
      artist,
      album,
      track,
      genre,
      year,
      picture: bestPicture,
      pictures,
      rawFrames
    };
  }

  function buildTextFrame(id, value) {
    if (value === undefined || value === null || String(value) === '') return null;
    const payload = encodeUtf16LeWithBom(String(value));
    const frameBody = new Uint8Array(1 + payload.length);
    frameBody[0] = 0x01; // UTF-16 with BOM
    frameBody.set(payload, 1);

    const header = new Uint8Array(10);
    header.set(writeAscii(id), 0);
    header.set(writeUint32BE(frameBody.length), 4);
    return concatUint8([header, frameBody]);
  }

  function buildApicFrame(picture) {
    if (!picture || !picture.data || picture.data.length === 0) return null;
    const dataBytes = toUint8(picture.data);
    const mime = normalizeImageMime(picture.mime, dataBytes);
    if (!mime || mime === '-->') return null;

    const mimeBytes = writeAscii(mime);
    const desc = String(picture.description || '');
    const pictureType = Number.isInteger(picture.pictureType) ? picture.pictureType : 3;

    let frameBody;
    if (!desc) {
      // Empty description uses ISO-8859-1 (0x00) for maximum compatibility (iTunes/Windows/NodeID3)
      frameBody = concatUint8([
        new Uint8Array([0x00]),
        mimeBytes,
        new Uint8Array([0x00, pictureType, 0x00]),
        dataBytes
      ]);
    } else {
      frameBody = concatUint8([
        new Uint8Array([0x01]),
        mimeBytes,
        new Uint8Array([0x00, pictureType]),
        encodeUtf16LeWithBom(desc),
        new Uint8Array([0x00, 0x00]),
        dataBytes
      ]);
    }

    const header = new Uint8Array(10);
    header.set(writeAscii('APIC'), 0);
    header.set(writeUint32BE(frameBody.length), 4);
    return concatUint8([header, frameBody]);
  }

  function buildRawV23Frame(id, body) {
    const header = new Uint8Array(10);
    header.set(writeAscii(id), 0);
    header.set(writeUint32BE(body.length), 4);
    return concatUint8([header, body]);
  }

  function buildId3v23TagAndReplace(mp3Input, updates = {}, options = {}) {
    const bytes = toUint8(mp3Input);
    const parsed = parseId3FromBuffer(bytes, options);
    const audioBytes = bytes.subarray(parsed.audioOffset);

    const nextTitle = updates.title !== undefined ? updates.title : parsed.title;
    const nextArtist = updates.artist !== undefined ? updates.artist : parsed.artist;
    const nextAlbum = updates.album !== undefined ? updates.album : parsed.album;
    const nextTrack = updates.track !== undefined ? updates.track : parsed.track;
    const nextGenre = updates.genre !== undefined ? updates.genre : parsed.genre;
    const nextYear = updates.year !== undefined ? updates.year : parsed.year;

    const managedIds = new Set([
      'TIT2', 'TT2', 'TPE1', 'TP1', 'TALB', 'TAL', 'TRCK', 'TRK',
      'TCON', 'TCO', 'TYER', 'TYE', 'TDRC', 'TDAT', 'TDA', 'APIC', 'PIC'
    ]);

    const frameChunks = [];

    // Preserve safe non-managed v2.3 frames (e.g., COMM, TXXX, TPOS, USLT, TPE2)
    if (parsed.version === 3) {
      for (const frame of parsed.rawFrames) {
        if (!managedIds.has(frame.id) && frame.id.length === 4) {
          frameChunks.push(buildRawV23Frame(frame.id, frame.body));
        }
      }
    }

    const textEntries = [
      ['TIT2', nextTitle],
      ['TPE1', nextArtist],
      ['TALB', nextAlbum],
      ['TRCK', nextTrack],
      ['TCON', nextGenre],
      ['TYER', nextYear]
    ];

    for (const [id, val] of textEntries) {
      const f = buildTextFrame(id, val);
      if (f) frameChunks.push(f);
    }

    const coverAction = updates.coverAction || 'keep';
    if (coverAction === 'set' && updates.coverData) {
      const picBytes = toUint8(updates.coverData);
      const picMime = normalizeImageMime(updates.coverMime, picBytes);
      const apic = buildApicFrame({
        mime: picMime,
        pictureType: 3,
        description: '',
        data: picBytes
      });
      if (apic) frameChunks.push(apic);
    } else if (coverAction === 'keep' && parsed.picture) {
      const apic = buildApicFrame({
        mime: parsed.picture.mime,
        pictureType: parsed.picture.pictureType ?? 3,
        description: parsed.picture.description || '',
        data: parsed.picture.data
      });
      if (apic) frameChunks.push(apic);
    }

    if (frameChunks.length === 0) {
      return new Uint8Array(audioBytes);
    }

    const framesBuffer = concatUint8(frameChunks);
    const id3Header = new Uint8Array(10);
    id3Header.set(writeAscii('ID3'), 0);
    id3Header[3] = 0x03; // v2.3.0
    id3Header[4] = 0x00;
    id3Header[5] = 0x00;
    id3Header.set(encodeSynchsafe32(framesBuffer.length), 6);

    return concatUint8([id3Header, framesBuffer, audioBytes]);
  }

  function decodeDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string') return null;
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!match) return null;
    const rawMime = match[1].trim();
    const b64 = match[2];
    let bytes;
    if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    } else {
      const binary = atob(b64);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
    }
    const mime = normalizeImageMime(rawMime, bytes);
    if (!detectImageMime(bytes) && !mime.startsWith('image/')) return null;
    return { mime, data: bytes };
  }

  return {
    ID3V1_GENRES,
    detectImageMime,
    normalizeImageMime,
    deunsynchronise,
    parseHeaderInfo,
    parseId3FromBuffer,
    selectBestPicture,
    computeCoverHash,
    buildId3v23TagAndReplace,
    decodeDataUrl
  };
}));
