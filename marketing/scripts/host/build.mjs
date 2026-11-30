// Builds the event-hosting reel end to end, in the order each step depends on:
//
//   footage  licence check, yt-dlp, ffmpeg 9:16 cuts           -> public/host/footage/*.mp4
//   voice    Kokoro speaks the script, Whisper finds each word  -> vo.wav, words.json
//   music    an original track + timed effects                  -> mix_raw.wav, nomusic_raw.wav
//   master   ffmpeg loudnorm to Instagram's loudness target     -> mix.wav, nomusic.wav
//   hall     HyperFrames renders the seat-map beat              -> hall.mp4
//   render   Remotion draws the rest and muxes the audio        -> out/as-host-reel.mp4, cover
//   variant  the same picture over voice and effects only       -> out/as-host-reel-no-music.mp4
//
//   npm run host                    # everything except footage and voice
//   npm run host -- --voice         # re-speak the script too
//   npm run host -- --footage       # re-check licences and re-cut the footage
//   npm run host -- --only=render
//
// Footage and voice are skipped unless asked for (or never made), so a picture
// or music change can't re-time the reel or re-fetch from the network by
// surprise. The voice step is the 30-second reel's, pointed at this reel with
// --reel host. Tools live in .venv and .tools (see the README).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REEL = join(ROOT, 'src', 'reels', 'host');
const TIMELINE = join(REEL, 'timeline.json');
const WORDS = join(REEL, 'words.json');
const FOOTAGE = join(REEL, 'footage.json');
const SNAPSHOT = join(ROOT, 'src', 'data', 'host.json');
const AUDIO = join(ROOT, 'public', 'host');
const COMPOSITION = join(ROOT, 'hyperframes', 'hall');
const OUT = 'out/as-host-reel';

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const only = args.find(a => a.startsWith('--only='))?.split('=')[1];
const footageMissing = () => readJson(FOOTAGE).clips.some(c => !existsSync(join(AUDIO, 'footage', `${c.id}.mp4`)));
const wants = step => {
  if (only) return only === step;
  if (step === 'voice') return args.includes('--voice') || !existsSync(WORDS);
  if (step === 'footage') return args.includes('--footage') || footageMissing();
  return true;
};

const PYTHON = join(ROOT, '.venv', 'Scripts', 'python.exe');
const REMOTION_BIN = join(ROOT, 'node_modules', '@remotion', 'compositor-win32-x64-msvc');
const FULL_FFMPEG = join(ROOT, '.tools', 'ffmpeg');
const FFMPEG = join(REMOTION_BIN, 'ffmpeg.exe');
// HyperFrames finds ffmpeg on PATH, and needs the full build: Remotion's trimmed
// one lacks the `setparams` filter HyperFrames encodes with.
const env = {
  ...process.env,
  PATH: [FULL_FFMPEG, REMOTION_BIN, process.env.PATH].join(delimiter),
  HYPERFRAMES_NO_TELEMETRY: '1'
};

function run(command, list, options = {}) {
  const shown = [command.split(/[\\/]/).pop(), ...list.map(a => (a.length > 60 ? `…${a.slice(-40)}` : a))].join(' ');
  console.log(`\n> ${shown}`);
  const result = spawnSync(command, list, { cwd: ROOT, env, stdio: options.capture ? 'pipe' : 'inherit', encoding: 'utf8' });
  if (result.status !== 0) {
    if (options.capture) console.error(result.stderr);
    process.exit(result.status || 1);
  }
  return result;
}

/** Two-pass loudnorm: measure, then apply. Reels play at about -14 LUFS. */
function master(input, output) {
  const { stderr } = run(
    FFMPEG,
    ['-hide_banner', '-nostats', '-i', input, '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'],
    { capture: true }
  );
  const stats = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));
  run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
    '-af',
    `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true,aresample=44100`,
    '-c:a', 'pcm_s16le', output
  ]);
  console.log(`  ${output.split(/[\\/]/).pop()}: was ${stats.input_i} LUFS, target -14`);
}

/** The same resolver as kit.jsx and music.py: a frame, or a word's frame + offset. */
function cue(timeline, words, name) {
  const value = timeline.cues[name];
  if (typeof value === 'number') return value;
  return Math.round(words[value.line][value.word].f + (value.offset ?? 0));
}

if (wants('footage')) run(process.execPath, [join(ROOT, 'scripts', 'host', 'footage.mjs')]);

if (wants('voice')) run(PYTHON, ['-I', join(ROOT, 'scripts', 'reel30', 'voice.py'), '--reel', 'host']);

if (wants('music')) run(PYTHON, ['-I', join(ROOT, 'scripts', 'host', 'music.py')]);

if (wants('master')) {
  master(join(AUDIO, 'mix_raw.wav'), join(AUDIO, 'mix.wav'));
  master(join(AUDIO, 'nomusic_raw.wav'), join(AUDIO, 'nomusic.wav'));
}

if (wants('hall')) {
  const timeline = readJson(TIMELINE);
  const words = readJson(WORDS);
  const scene = timeline.scenes.find(s => s.id === 'hall');
  const frames = scene.dur + timeline.wipe;
  const duration = frames / timeline.fps;

  writeFileSync(
    join(COMPOSITION, 'timing.js'),
    `// Written by scripts/host/build.mjs. Do not edit.\nwindow.TIMING = ${JSON.stringify({
      start: scene.start,
      fps: timeline.fps,
      duration,
      words: words.stage,
      stageDrop: cue(timeline, words, 'stageDrop'),
      labelsFrom: cue(timeline, words, 'labelsFrom'),
      seatsFrom: cue(timeline, words, 'seatsFrom'),
      seatsTo: cue(timeline, words, 'seatsTo'),
      entrance: cue(timeline, words, 'entrance'),
      hall: readJson(SNAPSHOT).hall
    })};\n`
  );

  const html = join(COMPOSITION, 'index.html');
  writeFileSync(html, readFileSync(html, 'utf8').replace(/data-duration="[^"]*"/, `data-duration="${duration.toFixed(4)}"`));

  const cli = join(ROOT, '.tools', 'hf', 'node_modules', 'hyperframes', 'dist', 'cli.js');
  if (!existsSync(cli)) throw new Error(`HyperFrames not found at ${cli}. See the README's setup section.`);
  run(process.execPath, [cli, 'render', COMPOSITION, '--output', join(AUDIO, 'hall.mp4'), '--fps', String(timeline.fps), '--quality', 'high']);
}

if (wants('render')) {
  const timeline = readJson(TIMELINE);
  const words = readJson(WORDS);
  const remotion = join(ROOT, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
  // Standard video range and bt709, which platforms re-encode without shifting colour.
  run(process.execPath, [remotion, 'render', 'HostReel', `${OUT}.mp4`, '--image-format=png', '--pixel-format=yuv420p', '--color-space=bt709']);
  // The cover: the mark stamped down under "Now, AS Company hosts your event."
  run(process.execPath, [remotion, 'still', 'HostReel', `${OUT}-cover.png`, `--frame=${cue(timeline, words, 'hostMark') + 22}`]);
}

if (wants('variant')) {
  // Voice and effects only, for laying a sound from Instagram's own library under
  // it. Same frames, so the picture is copied rather than rendered again.
  run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', `${OUT}.mp4`, '-i', join(AUDIO, 'nomusic.wav'),
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart',
    `${OUT}-no-music.mp4`
  ]);
}

console.log('\nDone.');
