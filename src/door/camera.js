// Reading QR codes from the phone's camera.
//
// Chrome on Android has a QR reader built in (BarcodeDetector) — fast, and
// it reads codes at an angle. Safari doesn't, so there jsQR decodes a
// downscaled frame instead, loaded only then. Either way the camera is looked
// at about eight times a second, which is plenty for someone holding a ticket
// up and leaves the phone cool through a whole evening at the door.

const EVERY_MS = 120

/**
 * Start the camera into `video` and call `onCodes` with the codes in every
 * frame it looks at — an empty list when there are none, which is how the
 * scanner knows a ticket has been taken away. Resolves with a stop() function.
 * `onEnded` is called if the system takes the camera away (another app, the
 * phone locking). Throws if there is no camera, or the browser was refused
 * permission — the caller says which.
 */
export async function startCamera(video, onCodes, { facingMode = 'environment', onEnded } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No camera here'), { name: 'NotSupportedError' })
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
  })
  video.setAttribute('playsinline', '') // iOS: play here, not full screen
  video.muted = true
  video.srcObject = stream
  await video.play().catch(() => {})

  let stopped = false
  for (const track of stream.getVideoTracks()) {
    track.addEventListener('ended', () => {
      if (!stopped) onEnded?.()
    })
  }

  let detector = null
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats()
      if (formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] })
    } catch {
      /* fall back to jsQR */
    }
  }
  const jsQR = detector ? null : (await import('jsqr')).default
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  let timer = 0
  async function look() {
    if (stopped) return
    try {
      // The system can pause a camera video and not resume it (iOS does after
      // a call, Control Center, the lock screen). A paused video keeps handing
      // over its last frame, and reading that one frame forever looks exactly
      // like a scanner that has stopped working.
      if (video.paused) video.play().catch(() => {})
      if (video.readyState >= 2 && video.videoWidth) {
        let codes
        if (detector) {
          // Every code in view, not just the first: with two tickets on one
          // screen, the first may be the one that was just admitted.
          codes = (await detector.detect(video)).map((f) => f.rawValue).filter(Boolean)
        } else {
          const w = Math.min(640, video.videoWidth)
          const h = Math.round((video.videoHeight * w) / video.videoWidth)
          canvas.width = w
          canvas.height = h
          ctx.drawImage(video, 0, 0, w, h)
          const text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data
          codes = text ? [text] : []
        }
        if (!stopped) onCodes(codes)
      }
    } catch {
      /* a frame that couldn't be read; try the next */
    }
    timer = setTimeout(look, EVERY_MS)
  }
  look()

  return () => {
    stopped = true
    clearTimeout(timer)
    stream.getTracks().forEach((t) => t.stop())
    video.srcObject = null
  }
}

// A beep you can hear over a crowd, and a buzz you can feel — no sound files.
let audio = null
export function unlockSound() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state === 'suspended') audio.resume()
  } catch {
    audio = null
  }
}

export function signal(ok) {
  try {
    navigator.vibrate?.(ok ? 80 : [220, 90, 220])
  } catch {
    /* no vibration */
  }
  if (!audio) return
  const tones = ok ? [[1046, 0, 0.09], [1318, 0.11, 0.12]] : [[196, 0, 0.45]]
  for (const [hz, start, length] of tones) {
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = ok ? 'sine' : 'square'
    osc.frequency.value = hz
    gain.gain.setValueAtTime(0.0001, audio.currentTime + start)
    gain.gain.exponentialRampToValueAtTime(0.35, audio.currentTime + start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + start + length)
    osc.connect(gain).connect(audio.destination)
    osc.start(audio.currentTime + start)
    osc.stop(audio.currentTime + start + length + 0.02)
  }
}
