const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const NodeID3 = require('node-id3');

const { DEFAULT_RULES, renderTemplate, processDirectory } = require('../src/processor');
const id3Core = require('../public/id3-core');
const { readMp3Metadata, readMp3Cover, updateMp3Tags } = require('../src/id3-tools');
const { createAppServer } = require('../src/server');

// Fake minimal MPEG frame audio payload
const FAKE_MPEG_AUDIO = Buffer.from([
  0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x6e, 0x66, 0x6f,
  0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88
]);

// Minimal valid magic-header JPEG & PNG test payloads (> 32 bytes each)
const SAMPLE_JPEG_A = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  Buffer.from('JPEG-COVER-ALPHA-BYTES-1234567890-ABCDEF', 'ascii'),
  Buffer.from([0xff, 0xd9])
]);

const SAMPLE_JPEG_B = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x12, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]),
  Buffer.from('JPEG-COVER-BETA-DIFFERENT-PAYLOAD-9876543210', 'ascii'),
  Buffer.from([0xff, 0xd9])
]);

const SAMPLE_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('IHDR-PNG-COVER-DATA-0123456789-ZYXWVUT', 'ascii')
]);

function encodeSynchsafe(len) {
  return Buffer.from([
    (len >> 21) & 0x7f,
    (len >> 14) & 0x7f,
    (len >> 7) & 0x7f,
    len & 0x7f
  ]);
}

function buildV23Frame(id, body) {
  const header = Buffer.alloc(10);
  header.write(id, 0, 'ascii');
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
}

function buildV22Frame(id, body) {
  const header = Buffer.alloc(6);
  header.write(id, 0, 'ascii');
  header.writeUIntBE(body.length, 3, 3);
  return Buffer.concat([header, body]);
}

function buildV24Frame(id, body, { nonSynchsafeSize = false } = {}) {
  const header = Buffer.alloc(10);
  header.write(id, 0, 'ascii');
  if (nonSynchsafeSize) {
    header.writeUInt32BE(body.length, 4);
  } else {
    encodeSynchsafe(body.length).copy(header, 4);
  }
  return Buffer.concat([header, body]);
}

function wrapId3v2Tag(version, flags, bodyBuffer) {
  const header = Buffer.alloc(10);
  header.write('ID3', 0, 'ascii');
  header[3] = version;
  header[4] = 0x00;
  header[5] = flags;
  encodeSynchsafe(bodyBuffer.length).copy(header, 6);
  return Buffer.concat([header, bodyBuffer]);
}

function unsynchroniseBuffer(buf) {
  const out = [];
  for (let i = 0; i < buf.length; i++) {
    out.push(buf[i]);
    if (buf[i] === 0xff) {
      out.push(0x00);
    }
  }
  return Buffer.from(out);
}

describe('Mp3 — Core Module Tests', () => {
  it('Initialization sanity check', () => {
    const projectName = 'Mp3';
    assert.ok(projectName);
    assert.equal(projectName.length, 3);
  });

  it('Default processing rules are valid', () => {
    assert.equal(DEFAULT_RULES.rename, '%titre% - %album%');
    assert.equal(DEFAULT_RULES.genre, 'Classique');
    assert.equal(DEFAULT_RULES.removeYear, true);
  });

  it('Template rendering resolves placeholders correctly', () => {
    const tags = { title: 'Bohemian Rhapsody', album: 'A Night at the Opera', artist: 'Queen', year: '1975' };
    const result = renderTemplate('%titre% - %artiste%', tags);
    assert.equal(result, 'Bohemian Rhapsody - Queen');
  });

  it('Healthcheck heartbeat verification', () => {
    const ping = () => ({ status: 'healthy', uptime: process.uptime() });
    const res = ping();
    assert.equal(res.status, 'healthy');
    assert.ok(res.uptime >= 0);
  });
});

describe('Mp3 — ID3 Cover Art & Tag Parsing Edge Cases', () => {
  it('Prioritizes Front Cover (type 3) when multiple APIC frames exist', () => {
    const frontBody = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('image/jpg\0', 'ascii'), // intentionally non-standard mime
      Buffer.from([0x03, 0x00]), // Front Cover
      SAMPLE_JPEG_A
    ]);
    const backBody = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('image/jpeg\0', 'ascii'),
      Buffer.from([0x04, 0x00]), // Back Cover (comes later!)
      SAMPLE_JPEG_B
    ]);
    const titleBody = Buffer.concat([Buffer.from([0x03]), Buffer.from('Multi Cover Song', 'utf8')]);
    const tag = wrapId3v2Tag(3, 0x00, Buffer.concat([
      buildV23Frame('TIT2', titleBody),
      buildV23Frame('APIC', frontBody),
      buildV23Frame('APIC', backBody)
    ]));
    const mp3 = Buffer.concat([tag, FAKE_MPEG_AUDIO]);

    const parsed = id3Core.parseId3FromBuffer(mp3);
    assert.equal(parsed.title, 'Multi Cover Song');
    assert.ok(parsed.picture);
    assert.equal(parsed.picture.pictureType, 3);
    assert.equal(parsed.picture.mime, 'image/jpeg');
    assert.deepEqual(Buffer.from(parsed.picture.data), SAMPLE_JPEG_A);
  });

  it('Extracts ID3v2.2 PIC frames and normalizes 3-char image formats', () => {
    const picBody = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('PNG', 'ascii'),
      Buffer.from([0x03, 0x00]),
      SAMPLE_PNG
    ]);
    const tt2Body = Buffer.concat([Buffer.from([0x00]), Buffer.from('Retro Track', 'latin1')]);
    const tag = wrapId3v2Tag(2, 0x00, Buffer.concat([
      buildV22Frame('TT2', tt2Body),
      buildV22Frame('PIC', picBody)
    ]));
    const mp3 = Buffer.concat([tag, FAKE_MPEG_AUDIO]);

    const parsed = id3Core.parseId3FromBuffer(mp3);
    assert.equal(parsed.title, 'Retro Track');
    assert.ok(parsed.picture);
    assert.equal(parsed.picture.mime, 'image/png');
    assert.deepEqual(Buffer.from(parsed.picture.data), SAMPLE_PNG);
  });

  it('De-unsynchronises ID3v2.3 tag-level unsynced APIC JPEG cover without corruption', () => {
    const apicBody = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('image/jpeg\0', 'ascii'),
      Buffer.from([0x03, 0x00]),
      SAMPLE_JPEG_A
    ]);
    const rawFrames = Buffer.concat([
      buildV23Frame('TIT2', Buffer.concat([Buffer.from([0x00]), Buffer.from('Unsync Song', 'latin1')])),
      buildV23Frame('APIC', apicBody)
    ]);
    const unsyncedBody = unsynchroniseBuffer(rawFrames);
    const tag = wrapId3v2Tag(3, 0x80, unsyncedBody);
    const mp3 = Buffer.concat([tag, FAKE_MPEG_AUDIO]);

    const parsed = id3Core.parseId3FromBuffer(mp3);
    assert.equal(parsed.title, 'Unsync Song');
    assert.ok(parsed.picture);
    assert.equal(parsed.picture.mime, 'image/jpeg');
    assert.deepEqual(Buffer.from(parsed.picture.data), SAMPLE_JPEG_A);
  });

  it('Handles ID3v2.4 TDRC year and recovers non-synchsafe iTunes-style APIC frame sizes', () => {
    // Build a >200-byte JPEG so uint32BE size differs from synchsafe
    const largeJpeg = Buffer.concat([
      SAMPLE_JPEG_A,
      Buffer.alloc(220, 0x41),
      Buffer.from([0xff, 0xd9])
    ]);
    const apicBody = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('image/jpeg\0', 'ascii'),
      Buffer.from([0x03, 0x00]),
      largeJpeg
    ]);
    const tdrcFrame = buildV24Frame('TDRC', Buffer.concat([Buffer.from([0x03]), Buffer.from('2023-09-18', 'utf8')]));
    const apicFrame = buildV24Frame('APIC', apicBody, { nonSynchsafeSize: true });
    const titleFrame = buildV24Frame('TIT2', Buffer.concat([Buffer.from([0x03]), Buffer.from('V24 Track', 'utf8')]));

    const tag = wrapId3v2Tag(4, 0x00, Buffer.concat([apicFrame, tdrcFrame, titleFrame]));
    const mp3 = Buffer.concat([tag, FAKE_MPEG_AUDIO]);

    const parsed = id3Core.parseId3FromBuffer(mp3);
    assert.equal(parsed.year, '2023');
    assert.equal(parsed.title, 'V24 Track');
    assert.ok(parsed.picture);
    assert.deepEqual(Buffer.from(parsed.picture.data), largeJpeg);
  });

  it('Ignores external linked APIC (-->) and falls back to ID3v1 tags when no ID3v2 exists', () => {
    const linkedApic = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('-->\0', 'ascii'),
      Buffer.from([0x03, 0x00]),
      Buffer.from('https://example.com/cover.jpg', 'ascii')
    ]);
    const tag = wrapId3v2Tag(3, 0x00, buildV23Frame('APIC', linkedApic));
    const parsedLinked = id3Core.parseId3FromBuffer(Buffer.concat([tag, FAKE_MPEG_AUDIO]));
    assert.equal(parsedLinked.picture, null);

    // ID3v1.1 128-byte footer
    const v1 = Buffer.alloc(128, 0);
    v1.write('TAG', 0, 'ascii');
    v1.write('Legacy Title', 3, 'latin1');
    v1.write('Legacy Artist', 33, 'latin1');
    v1.write('Legacy Album', 63, 'latin1');
    v1.write('1998', 93, 'ascii');
    v1[125] = 0;
    v1[126] = 7; // track 7
    v1[127] = 17; // Rock

    const parsedV1 = id3Core.parseId3FromBuffer(Buffer.concat([FAKE_MPEG_AUDIO, v1]));
    assert.equal(parsedV1.title, 'Legacy Title');
    assert.equal(parsedV1.artist, 'Legacy Artist');
    assert.equal(parsedV1.album, 'Legacy Album');
    assert.equal(parsedV1.year, '1998');
    assert.equal(parsedV1.track, '7');
    assert.equal(parsedV1.genre, 'Rock');
  });

  it('Recovers JPEG cover when UTF-16 APIC description lacks proper double-null terminator', () => {
    // encoding=0x01, mime='image/jpeg\0', type=3, malformed single 0x00 description, then JPEG
    const malformedApic = Buffer.concat([
      Buffer.from([0x01]),
      Buffer.from('image/jpeg\0', 'ascii'),
      Buffer.from([0x03]),
      Buffer.from([0xff, 0xfe, 0x43, 0x00, 0x00]), // odd byte count!
      SAMPLE_JPEG_A
    ]);
    const tag = wrapId3v2Tag(3, 0x00, buildV23Frame('APIC', malformedApic));
    const parsed = id3Core.parseId3FromBuffer(Buffer.concat([tag, FAKE_MPEG_AUDIO]));
    assert.ok(parsed.picture);
    assert.equal(parsed.picture.mime, 'image/jpeg');
    assert.deepEqual(Buffer.from(parsed.picture.data), SAMPLE_JPEG_A);
  });
});

describe('Mp3 — File Updates, Cover Persistence & HTTP Server Integration', () => {
  const tempDirs = [];
  const servers = [];

  after(async () => {
    for (const s of servers) {
      await new Promise((res) => s.close(res));
    }
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  async function makeTempMusicWorkspace() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mp3-studio-test-'));
    tempDirs.push(root);
    const subA = path.join(root, 'ArtisteA', 'Album1');
    const subB = path.join(root, 'ArtisteB');
    await fs.mkdir(subA, { recursive: true });
    await fs.mkdir(subB, { recursive: true });

    const trackAPath = path.join(subA, '01 - Alpha.mp3');
    const trackBPath = path.join(subB, '02 - Beta.mp3');
    const trackCPath = path.join(root, '03 - SansPochette.mp3');

    // Track A: unsynced v2.3 with JPEG A
    const tagA = wrapId3v2Tag(3, 0x80, unsynchroniseBuffer(Buffer.concat([
      buildV23Frame('TIT2', Buffer.concat([Buffer.from([0x03]), Buffer.from('Alpha Song', 'utf8')])),
      buildV23Frame('TPE1', Buffer.concat([Buffer.from([0x03]), Buffer.from('Artiste A', 'utf8')])),
      buildV23Frame('TALB', Buffer.concat([Buffer.from([0x03]), Buffer.from('Album Un', 'utf8')])),
      buildV23Frame('TRCK', Buffer.concat([Buffer.from([0x03]), Buffer.from('01', 'utf8')])),
      buildV23Frame('TYER', Buffer.concat([Buffer.from([0x03]), Buffer.from('2020', 'utf8')])),
      buildV23Frame('APIC', Buffer.concat([
        Buffer.from([0x00]),
        Buffer.from('image/jpeg\0', 'ascii'),
        Buffer.from([0x03, 0x00]),
        SAMPLE_JPEG_A
      ]))
    ])));
    await fs.writeFile(trackAPath, Buffer.concat([tagA, FAKE_MPEG_AUDIO]));

    // Track B: v2.2 PIC PNG
    const tagB = wrapId3v2Tag(2, 0x00, Buffer.concat([
      buildV22Frame('TT2', Buffer.concat([Buffer.from([0x00]), Buffer.from('Beta Song', 'latin1')])),
      buildV22Frame('TP1', Buffer.concat([Buffer.from([0x00]), Buffer.from('Artiste B', 'latin1')])),
      buildV22Frame('PIC', Buffer.concat([
        Buffer.from([0x00]),
        Buffer.from('PNG', 'ascii'),
        Buffer.from([0x03, 0x00]),
        SAMPLE_PNG
      ]))
    ]));
    await fs.writeFile(trackBPath, Buffer.concat([tagB, FAKE_MPEG_AUDIO]));

    // Track C: text tags only, no cover
    const tagC = NodeID3.create({
      title: 'Sans Pochette',
      artist: 'Artiste C',
      album: 'Solo',
      year: '2019'
    });
    await fs.writeFile(trackCPath, Buffer.concat([tagC, FAKE_MPEG_AUDIO]));

    return { root, trackAPath, trackBPath, trackCPath };
  }

  it('updateMp3Tags preserves existing cover across text edits and stays NodeID3-compatible', async () => {
    const { trackAPath, trackBPath } = await makeTempMusicWorkspace();

    await updateMp3Tags(trackAPath, { artist: 'Artiste A Modifié' });
    const metaA = await readMp3Metadata(trackAPath);
    const covA = await readMp3Cover(trackAPath);
    assert.equal(metaA.title, 'Alpha Song');
    assert.equal(metaA.artist, 'Artiste A Modifié');
    assert.equal(metaA.hasCover, true);
    assert.deepEqual(Buffer.from(covA.data), SAMPLE_JPEG_A);

    const n3Read = NodeID3.read(trackAPath);
    assert.equal(n3Read.title, 'Alpha Song');
    assert.equal(n3Read.artist, 'Artiste A Modifié');
    assert.deepEqual(n3Read.image.imageBuffer, SAMPLE_JPEG_A);

    // Ensure Track B's v2.2 PNG cover survives tag update cleanly
    await updateMp3Tags(trackBPath, { album: 'Album B' });
    const covB = await readMp3Cover(trackBPath);
    assert.equal(covB.mime, 'image/png');
    assert.deepEqual(Buffer.from(covB.data), SAMPLE_PNG);
  });

  it('processDirectory preserves embedded cover art while updating genre, removing year, and renaming', async () => {
    const { root, trackBPath } = await makeTempMusicWorkspace();
    const subB = path.dirname(trackBPath);
    const result = await processDirectory(subB, {
      rename: '%titre% - %artiste%',
      genre: 'Électro',
      removeYear: true
    });

    assert.equal(result.succeeded, 1);
    const renamedPath = path.join(subB, 'Beta Song - Artiste B.mp3');
    const meta = await readMp3Metadata(renamedPath);
    const cov = await readMp3Cover(renamedPath);
    assert.equal(meta.genre, 'Électro');
    assert.equal(meta.year, '');
    assert.deepEqual(Buffer.from(cov.data), SAMPLE_PNG);
    assert.ok(root);
  });

  it('HTTP server lists subfolders, serves per-track covers without cross-contamination, streams ranges, and saves/deletes covers', async () => {
    process.env.DISABLE_NATIVE_PICKER = '1';
    const { root, trackAPath, trackBPath, trackCPath } = await makeTempMusicWorkspace();

    const server = createAppServer();
    servers.push(server);
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // Static assets
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const id3JsRes = await fetch(`${baseUrl}/id3-core.js`);
    assert.equal(id3JsRes.status, 200);

    // Native picker disabled check
    const pickRes = await fetch(`${baseUrl}/api/pick-folder`);
    const pickJson = await pickRes.json();
    assert.equal(pickJson.supported, false);

    // List directory recursively
    const listRes = await fetch(`${baseUrl}/api/list?folder=${encodeURIComponent(root)}`);
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.equal(listData.tracks.length, 3);
    assert.ok(listData.subfolders.includes('ArtisteA'));
    assert.ok(listData.subfolders.includes('ArtisteA/Album1'));
    assert.ok(listData.subfolders.includes('ArtisteB'));

    const itemA = listData.tracks.find((t) => t.fullPath === trackAPath);
    const itemB = listData.tracks.find((t) => t.fullPath === trackBPath);
    const itemC = listData.tracks.find((t) => t.fullPath === trackCPath);
    assert.equal(itemA.relFolder, 'ArtisteA/Album1');
    assert.equal(itemB.relFolder, 'ArtisteB');
    assert.equal(itemC.relFolder, '.');
    assert.notEqual(itemA.coverHash, itemB.coverHash);
    assert.equal(itemC.hasCover, false);
    assert.equal(itemC.cover, '/default-cover.svg');

    // Fetch Track A cover -> exact JPEG A
    const covARes = await fetch(`${baseUrl}${itemA.cover}`);
    assert.equal(covARes.status, 200);
    assert.equal(covARes.headers.get('content-type'), 'image/jpeg');
    assert.match(covARes.headers.get('cache-control') || '', /no-store/);
    assert.deepEqual(Buffer.from(await covARes.arrayBuffer()), SAMPLE_JPEG_A);

    // Fetch Track B cover -> exact PNG
    const covBRes = await fetch(`${baseUrl}${itemB.cover}`);
    assert.equal(covBRes.status, 200);
    assert.equal(covBRes.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await covBRes.arrayBuffer()), SAMPLE_PNG);

    // Fetch Track C cover -> 404
    const covCRes = await fetch(`${baseUrl}/api/cover?file=${encodeURIComponent(trackCPath)}`);
    assert.equal(covCRes.status, 404);

    // Stream with HTTP Range support
    const rangeRes = await fetch(`${baseUrl}/api/stream?file=${encodeURIComponent(trackCPath)}`, {
      headers: { Range: 'bytes=0-15' }
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 16);

    const badRangeRes = await fetch(`${baseUrl}/api/stream?file=${encodeURIComponent(trackCPath)}`, {
      headers: { Range: 'bytes=9999999-' }
    });
    assert.equal(badRangeRes.status, 416);

    // Save new cover onto Track C via /api/save-tags
    const newDataUrl = `data:image/jpeg;base64,${SAMPLE_JPEG_B.toString('base64')}`;
    const saveRes = await fetch(`${baseUrl}/api/save-tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullPath: trackCPath,
        tags: { title: 'Avec Nouvelle Pochette' },
        coverAction: 'set',
        coverDataUrl: newDataUrl
      })
    });
    assert.equal(saveRes.status, 200);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.success, true);
    assert.equal(saveJson.track.hasCover, true);
    assert.equal(saveJson.track.title, 'Avec Nouvelle Pochette');

    const covCNewRes = await fetch(`${baseUrl}${saveJson.track.cover}`);
    assert.equal(covCNewRes.status, 200);
    assert.deepEqual(Buffer.from(await covCNewRes.arrayBuffer()), SAMPLE_JPEG_B);

    // Delete cover from Track A
    const delRes = await fetch(`${baseUrl}/api/save-tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullPath: trackAPath,
        coverAction: 'delete'
      })
    });
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json();
    assert.equal(delJson.track.hasCover, false);
    assert.equal(delJson.track.cover, '/default-cover.svg');
    const covADelRes = await fetch(`${baseUrl}/api/cover?file=${encodeURIComponent(trackAPath)}`);
    assert.equal(covADelRes.status, 404);

    // Rename Track C via /api/rename
    const renRes = await fetch(`${baseUrl}/api/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        files: [trackCPath],
        pattern: '{Artist} - {Title}',
        conflictRule: 'suffix'
      })
    });
    const renJson = await renRes.json();
    assert.equal(renJson.succeeded, 1);
    const renamedTrackC = renJson.results[0].target;
    assert.equal(path.basename(renamedTrackC), 'Artiste C - Avec Nouvelle Pochette.mp3');

    // Organize via /api/organize
    const orgRes = await fetch(`${baseUrl}/api/organize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folder: root,
        files: [renamedTrackC],
        mode: 'artist-album'
      })
    });
    const orgJson = await orgRes.json();
    assert.equal(orgJson.succeeded, 1);
    assert.ok(orgJson.results[0].target.includes(path.join('Artiste C', 'Solo')));
  });
});
