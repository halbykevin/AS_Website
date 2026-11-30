// The hosting reel's live-action footage: licence check, yt-dlp, ffmpeg.
//
//   node scripts/host/footage.mjs            # check, fetch what's missing, cut every clip
//   node scripts/host/footage.mjs --check    # licences only, nothing downloaded
//   node scripts/host/footage.mjs --only=concert,game
//
// The list is src/reels/host/footage.json. For each clip:
//
//   1. Licence. A Mixkit page states its licence in its own markup
//      (data-license="videoFree" | "videoRestricted"), and the two are opposites
//      for us: Free allows advertising and company social media, Restricted
//      forbids both. So the page is read again on every run, and a clip that has
//      turned Restricted, or whose file isn't the page's video, stops the build.
//      Anything not from Mixkit must say `"licence": "own"`: footage AS shot.
//   2. Fetch. yt-dlp downloads the source once into .tools/footage/ (git-ignored),
//      at the highest resolution listed. Mixkit pages only expose a 720p preview
//      to yt-dlp's generic extractor, so the manifest names the 4K file itself.
//      A YouTube or Instagram URL of AS's own works the same way.
//   3. Cut. ffmpeg trims, slows if asked, crops a 9:16 window at `focus`, scales
//      to 1080x1920 and writes public/host/footage/<id>.mp4 with no audio. The
//      grade (darkening, colour) is the reel's, applied in Remotion, so a clip
//      can be re-timed without re-deciding its look.
//
// The cut clips are committed, like the mastered audio, so the reel re-renders
// without yt-dlp or the network. The sources are not.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MANIFEST = join(ROOT, 'src', 'reels', 'host', 'footage.json');
const CACHE = join(ROOT, '.tools', 'footage');
const OUT = join(ROOT, 'public', 'host', 'footage');
const PYTHON = join(ROOT, '.venv', 'Scripts', 'python.exe');
const FFMPEG_DIR = join(ROOT, '.tools', 'ffmpeg');
const FFMPEG = join(FFMPEG_DIR, 'ffmpeg.exe');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const only = args.find(a => a.startsWith('--only='))?.split('=')[1].split(',');

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const clips = manifest.clips.filter(c => !only || only.includes(c.id));

function run(command, list, label) {
  const result = spawnSync(command, list, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    throw new Error(`${label} failed (${result.status})`);
  }
  return result.stdout;
}

/** The video id in an assets.mixkit.co/videos/<id>/<id>-<height>.mp4 URL. */
const mixkitId = url => url.match(/\/videos\/(\d+)\//)?.[1];

async function checkLicence(clip) {
  if (clip.licence === 'own') return 'own footage';
  if (clip.licence !== 'mixkit-free') throw new Error(`${clip.id}: licence "${clip.licence}" is not one this reel may use`);
  const page = new URL(clip.page);
  const media = new URL(clip.media);
  if (page.hostname !== 'mixkit.co' || media.hostname !== 'assets.mixkit.co') {
    throw new Error(`${clip.id}: a mixkit-free clip must come from mixkit.co`);
  }
  const pageId = clip.page.match(/-(\d+)\/?$/)?.[1];
  const fileId = clip.media.match(/videos\/(\d+)\//)?.[1];
  if (!pageId || pageId !== fileId) throw new Error(`${clip.id}: the file (${fileId}) is not the page's video (${pageId})`);

  const response = await fetch(clip.page, { headers: { 'User-Agent': 'Mozilla/5.0 (footage licence check)' } });
  if (!response.ok) throw new Error(`${clip.id}: ${clip.page} answered ${response.status}`);
  const html = await response.text();
  const stated = [...new Set([...html.matchAll(/data-license="(video[A-Za-z]+)"/g)].map(m => m[1]))];
  if (stated.length !== 1 || stated[0] !== 'videoFree') {
    throw new Error(`${clip.id}: the page states ${stated.join(' + ') || 'no licence'}, not videoFree. Don't use it in an advert.`);
  }
  return 'Mixkit Free';
}

function fetchSource(clip) {
  mkdirSync(CACHE, { recursive: true });
  const name = clip.licence === 'own' ? clip.id : `mixkit-${mixkitId(clip.media)}-${clip.media.match(/-(\d+)\.mp4$/)?.[1] ?? 'src'}`;
  const found = readdirSync(CACHE).find(f => f.startsWith(`${name}.`) && !f.endsWith('.part'));
  if (found) return join(CACHE, found);
  console.log(`  yt-dlp ${clip.media}`);
  run(
    PYTHON,
    [
      '-I', '-m', 'yt_dlp',
      '--no-playlist', '--no-progress', '--no-mtime',
      '--ffmpeg-location', FFMPEG_DIR,
      '-f', 'bv*+ba/b',
      '--remux-video', 'mp4',
      '-o', join(CACHE, `${name}.%(ext)s`),
      clip.media
    ],
    `yt-dlp ${clip.id}`
  );
  const saved = readdirSync(CACHE).find(f => f.startsWith(`${name}.`) && !f.endsWith('.part'));
  if (!saved) throw new Error(`${clip.id}: yt-dlp finished but nothing was saved`);
  return join(CACHE, saved);
}

function cut(clip, source) {
  mkdirSync(OUT, { recursive: true });
  const speed = clip.speed ?? 1;
  const zoom = clip.zoom ?? 1;
  const [fx, fy] = clip.focus ?? [0.5, 0.5];
  // The widest 9:16 window the frame allows, narrowed by `zoom`, placed at `focus`.
  const crop =
    `crop=w='trunc(min(iw,ih*9/16)/${zoom}/2)*2':h='trunc(min(ih,iw*16/9)/${zoom}/2)*2'` +
    `:x='(iw-ow)*${fx}':y='(ih-oh)*${fy}'`;
  const filters = [
    `setpts=PTS/${speed}`,
    crop,
    'scale=1080:1920:flags=lanczos',
    'fps=30',
    'format=yuv420p'
  ].join(',');
  const output = join(OUT, `${clip.id}.mp4`);
  run(
    FFMPEG,
    [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', String(clip.in), '-t', String(clip.dur * speed), '-i', source,
      '-vf', filters, '-an',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
      '-movflags', '+faststart',
      output
    ],
    `ffmpeg ${clip.id}`
  );
  return output;
}

let failed = false;
for (const clip of clips) {
  try {
    const licence = await checkLicence(clip);
    if (checkOnly) {
      console.log(`ok  ${clip.id.padEnd(11)} ${licence}`);
      continue;
    }
    const source = fetchSource(clip);
    cut(clip, source);
    console.log(`ok  ${clip.id.padEnd(11)} ${licence}  ${clip.dur}s from ${clip.in}s -> public/host/footage/${clip.id}.mp4`);
  } catch (error) {
    failed = true;
    console.error(`NO  ${error.message}`);
  }
}
if (!existsSync(FFMPEG)) console.warn(`(no full ffmpeg at ${FFMPEG}: see the README's tools section)`);
// exitCode, not exit(): exiting while fetch's sockets close trips a libuv assertion on Windows.
if (failed) process.exitCode = 1;
