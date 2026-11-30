// Builds the Christmas reel end to end, in the order each step depends on:
//
//   voice    Kokoro speaks the script, Whisper finds each word  -> vo.wav, words.json
//   music    Jingle Bells, arranged in code + timed effects     -> mix_raw.wav, nomusic_raw.wav
//   master   ffmpeg loudnorm to Instagram's loudness target     -> mix.wav, nomusic.wav
//   calendar HyperFrames renders the advent-calendar beat       -> calendar.mp4
//   render   Remotion draws the rest and muxes the audio        -> out/as-christmas-reel.mp4, cover
//   variant  the same picture over voice and effects only       -> out/as-christmas-reel-no-music.mp4
//
//   npm run xmas                   # everything except the voice
//   npm run xmas -- --voice        # re-speak the script too
//   npm run xmas -- --only=render
//
// The voice is skipped by default (unless it has never been made) so a picture
// or music change can't move the timing by surprise. The voice step is the
// 30-second reel's, pointed at this reel with --reel xmas. Tools live in .venv
// and .tools (see the README).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REEL = join(ROOT, 'src', 'reels', 'xmas');
const TIMELINE = join(REEL, 'timeline.json');
const WORDS = join(REEL, 'words.json');
const WHEEL = join(ROOT, 'src', 'data', 'xmas-wheel.json');
const AUDIO = join(ROOT, 'public', 'xmas');
const COMPOSITION = join(ROOT, 'hyperframes', 'calendar');
const OUT = 'out/as-christmas-reel';

const args = process.argv.slice(2);
const only = args.find(a => a.startsWith('--only='))?.split('=')[1];
const wants = step => (only ? only === step : step !== 'voice' || args.includes('--voice') || !existsSync(WORDS));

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

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

/** The same resolver as kit.jsx and music.py: a frame, or a word's frame + offset. */
function cue(timeline, words, name) {
  const value = timeline.cues[name];
  if (typeof value === 'number') return value;
  return Math.round(words[value.line][value.word].f + (value.offset ?? 0));
}

const wheel = readJson(WHEEL);
if (wheel.draft) {
  console.warn(
    '\n  ! The wheel in this reel is the DRAFT December wheel (src/data/xmas-wheel.json).\n' +
      '    Set those slices in the store admin (/admin/spin), run `npm run xmas:wheel`, then\n' +
      '    rebuild. Don\'t post a render made from the draft: the advert must show the app\'s wheel.\n'
  );
}

if (wants('voice')) run(PYTHON, ['-I', join(ROOT, 'scripts', 'reel30', 'voice.py'), '--reel', 'xmas']);

if (wants('music')) run(PYTHON, ['-I', join(ROOT, 'scripts', 'xmas', 'music.py')]);

if (wants('master')) {
  master(join(AUDIO, 'mix_raw.wav'), join(AUDIO, 'mix.wav'));
  master(join(AUDIO, 'nomusic_raw.wav'), join(AUDIO, 'nomusic.wav'));
}

if (wants('calendar')) {
  const timeline = readJson(TIMELINE);
  const words = readJson(WORDS);
  const scene = timeline.scenes.find(s => s.id === 'calendar');
  const frames = scene.dur + timeline.wipe;
  const duration = frames / timeline.fps;

  writeFileSync(
    join(COMPOSITION, 'timing.js'),
    `// Written by scripts/xmas/build.mjs. Do not edit.\nwindow.TIMING = ${JSON.stringify({
      start: scene.start,
      fps: timeline.fps,
      duration,
      words: words.dates,
      doorsFrom: cue(timeline, words, 'doorsFrom'),
      doorsTo: cue(timeline, words, 'doorsTo'),
      everyDay: cue(timeline, words, 'everyDay'),
      // December 2026 opens on a Tuesday; src/reels/xmas/campaign.js says the same.
      firstWeekday: 1,
      lastDay: 31
    })};\n`
  );

  const html = join(COMPOSITION, 'index.html');
  writeFileSync(html, readFileSync(html, 'utf8').replace(/data-duration="[^"]*"/, `data-duration="${duration.toFixed(4)}"`));

  const cli = join(ROOT, '.tools', 'hf', 'node_modules', 'hyperframes', 'dist', 'cli.js');
  if (!existsSync(cli)) throw new Error(`HyperFrames not found at ${cli}. See the README's setup section.`);
  run(process.execPath, [cli, 'render', COMPOSITION, '--output', join(AUDIO, 'calendar.mp4'), '--fps', String(timeline.fps), '--quality', 'high']);
}

if (wants('render')) {
  const timeline = readJson(TIMELINE);
  const words = readJson(WORDS);
  const remotion = join(ROOT, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
  // Standard video range and bt709, which platforms re-encode without shifting colour.
  run(process.execPath, [remotion, 'render', 'ChristmasReel', `${OUT}.mp4`, '--image-format=png', '--pixel-format=yuv420p', '--color-space=bt709']);
  // The cover: the calendar landed on 31, the gifts out, the headline complete.
  run(process.execPath, [remotion, 'still', 'ChristmasReel', `${OUT}-cover.png`, `--frame=${cue(timeline, words, 'gifts') + 26}`]);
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

if (wheel.draft) console.warn('\n  ! Built from the DRAFT wheel. See above.');
console.log('\nDone.');
