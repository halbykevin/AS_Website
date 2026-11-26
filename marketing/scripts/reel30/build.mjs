// Builds the 30-second reel end to end, in the order each step depends on:
//
//   voice  Kokoro speaks the script, Whisper finds each word  -> vo.wav, words.json
//   music  original track + effects from the same timeline     -> mix_raw.wav, nomusic_raw.wav
//   master ffmpeg loudnorm to Instagram's loudness target      -> mix.wav, nomusic.wav
//   map    HyperFrames renders the delivery beat               -> delivery.mp4
//   render Remotion draws the rest and muxes the audio         -> out/as-app-reel-30s.mp4, cover
//   variant the same picture over voice and effects only       -> out/as-app-reel-30s-no-music.mp4
//
//   npm run reel30                 # everything except the voice
//   npm run reel30 -- --voice      # re-speak the script too
//   npm run reel30 -- --only=render
//
// The voice is skipped by default so a picture or music tweak can't change the
// timing by surprise. Tools live in .venv and .tools (see README).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const AUDIO = join(ROOT, 'public', 'reel30');
const TIMELINE = join(ROOT, 'src', 'reels', 'app30', 'timeline.json');
const WORDS = join(ROOT, 'src', 'reels', 'app30', 'words.json');
const COMPOSITION = join(ROOT, 'hyperframes', 'delivery');

const args = process.argv.slice(2);
const only = args.find(a => a.startsWith('--only='))?.split('=')[1];
const wants = step => (only ? only === step : step !== 'voice' || args.includes('--voice'));

const PYTHON = join(ROOT, '.venv', 'Scripts', 'python.exe');
const REMOTION_BIN = join(ROOT, 'node_modules', '@remotion', 'compositor-win32-x64-msvc');
const FULL_FFMPEG = join(ROOT, '.tools', 'ffmpeg');
const FFMPEG = join(REMOTION_BIN, 'ffmpeg.exe');
// HyperFrames finds ffmpeg and ffprobe on PATH. Remotion's ffprobe is fine, but its
// trimmed ffmpeg lacks the `setparams` filter HyperFrames encodes with, so the full
// build comes first.
const env = {
  ...process.env,
  PATH: [FULL_FFMPEG, REMOTION_BIN, process.env.PATH].join(delimiter),
  HYPERFRAMES_NO_TELEMETRY: '1'
};

function run(command, list, options = {}) {
  const shown = [command.split(/[\\/]/).pop(), ...list.map(a => (a.length > 60 ? `…${a.slice(-40)}` : a))].join(' ');
  console.log(`\n> ${shown}`);
  const result = spawnSync(command, list, { cwd: ROOT, env, stdio: options.capture ? 'pipe' : 'inherit', encoding: 'utf8', shell: options.shell });
  if (result.status !== 0) {
    if (options.capture) console.error(result.stderr);
    process.exit(result.status || 1);
  }
  return result;
}

/** Two-pass loudnorm: measure, then apply. Reels play at about -14 LUFS. */
function master(input, output) {
  const measured = run(
    FFMPEG,
    ['-hide_banner', '-nostats', '-i', input, '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'],
    { capture: true }
  );
  const { stderr } = measured;
  const stats = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));
  run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
    '-af',
    `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true,aresample=44100`,
    '-c:a', 'pcm_s16le', output
  ]);
  console.log(`  ${output.split(/[\\/]/).pop()}: was ${stats.input_i} LUFS, target -14`);
}

if (wants('voice')) run(PYTHON, ['-I', join(ROOT, 'scripts', 'reel30', 'voice.py')]);

if (wants('music')) run(PYTHON, ['-I', join(ROOT, 'scripts', 'reel30', 'music.py')]);

if (wants('master')) {
  master(join(AUDIO, 'mix_raw.wav'), join(AUDIO, 'mix.wav'));
  master(join(AUDIO, 'nomusic_raw.wav'), join(AUDIO, 'nomusic.wav'));
}

if (wants('map')) {
  const timeline = JSON.parse(readFileSync(TIMELINE, 'utf8'));
  const words = JSON.parse(readFileSync(WORDS, 'utf8'));
  const scene = timeline.scenes.find(s => s.id === 'delivery');
  const duration = scene.dur + timeline.wipe;

  writeFileSync(
    join(COMPOSITION, 'timing.js'),
    `// Written by scripts/reel30/build.mjs. Do not edit.\nwindow.TIMING = ${JSON.stringify({
      start: scene.start,
      fps: timeline.fps,
      words: words.delivery,
      pins: timeline.cues.deliveryPins
    })};\n`
  );

  const html = join(COMPOSITION, 'index.html');
  const page = readFileSync(html, 'utf8').replace(/data-duration="[^"]*"/, `data-duration="${(duration / timeline.fps).toFixed(4)}"`);
  writeFileSync(html, page);

  const cli = join(ROOT, '.tools', 'hf', 'node_modules', 'hyperframes', 'dist', 'cli.js');
  if (!existsSync(cli)) throw new Error(`HyperFrames not found at ${cli}. See the README's setup section.`);
  run(process.execPath, [cli, 'render', COMPOSITION, '--output', join(AUDIO, 'delivery.mp4'), '--fps', String(timeline.fps), '--quality', 'high']);
}

if (wants('render')) {
  const remotion = join(ROOT, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
  // Standard video range and bt709, which platforms re-encode without shifting colour.
  run(process.execPath, [remotion, 'render', 'AppReel30', 'out/as-app-reel-30s.mp4', '--image-format=png', '--pixel-format=yuv420p', '--color-space=bt709']);
  run(process.execPath, [remotion, 'still', 'AppReel30', 'out/as-app-reel-30s-cover.png', `--frame=${JSON.parse(readFileSync(TIMELINE, 'utf8')).wheel.land + 10}`]);
}

if (wants('variant')) {
  // Voice and effects only, for adding a sound from Instagram's own library. Same
  // frames, so the picture is copied rather than rendered a second time.
  run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', 'out/as-app-reel-30s.mp4', '-i', join(AUDIO, 'nomusic.wav'),
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart',
    'out/as-app-reel-30s-no-music.mp4'
  ]);
}

console.log('\nDone.');
