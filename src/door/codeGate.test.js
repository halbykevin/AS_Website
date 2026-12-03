// node --test src/door/
import test from 'node:test'
import assert from 'node:assert/strict'
import { codeGate } from './codeGate.js'

// Feed the gate one frame every 120 ms (the camera's pace) and collect what it
// hands over. `frames` is [[fromMs, toMs, codes, opts?], ...].
function run(frames, gate = codeGate()) {
  const out = []
  for (const [from, to, codes, opts] of frames) {
    for (let t = from; t < to; t += 120) {
      const code = gate.offer(codes, t, typeof opts === 'function' ? opts(t) : opts)
      if (code) out.push([code, t])
    }
  }
  return out.map(([c]) => c)
}

test('a ticket held up for a long time is checked once', () => {
  assert.deepEqual(run([[0, 20_000, ['A']]]), ['A'])
})

test('the next ticket, held up while an answer is on screen, is checked once the screen is free', () => {
  // A at 0 → an answer is up until 2200 ms; B is held from 700 ms on.
  const busy = (t) => ({ busy: t > 0 && t < 2200 })
  assert.deepEqual(run([[0, 700, ['A'], busy], [700, 8000, ['B'], busy]]), ['A', 'B'])
})

test('the same ticket shown again after leaving the camera is checked again', () => {
  assert.deepEqual(run([[0, 2000, ['A']], [2000, 5500, []], [5500, 7000, ['A']]]), ['A', 'A'])
})

test('a code that only flickers out of view for a moment is not checked twice', () => {
  assert.deepEqual(run([[0, 2000, ['A']], [2000, 3500, []], [3500, 6000, ['A']]]), ['A'])
})

test('a stray code shown while busy is not remembered as handled', () => {
  const gate = codeGate()
  assert.equal(gate.offer(['A'], 0), 'A')
  assert.equal(gate.offer(['B'], 100, { busy: true }), null)
  assert.equal(gate.offer(['B'], 200), 'B')
})

test('two codes in one frame: the one already handled does not hide the new one', () => {
  assert.deepEqual(run([[0, 3000, ['A']], [3000, 6000, ['A', 'B']]]), ['A', 'B'])
})

test('a poster QR that stays in view is not re-checked after every ticket', () => {
  assert.deepEqual(
    run([[0, 2000, ['POSTER']], [2000, 4000, ['POSTER', 'A']], [4000, 6000, ['POSTER']], [6000, 8000, ['POSTER', 'B']]]),
    ['POSTER', 'A', 'B'],
  )
})

test('reset: whatever is in view is checked again', () => {
  const gate = codeGate()
  assert.equal(gate.offer(['A'], 0), 'A')
  assert.equal(gate.offer(['A'], 500), null)
  assert.equal(gate.holding(500), true)
  gate.reset()
  assert.equal(gate.holding(600), false)
  assert.equal(gate.offer(['A'], 620), 'A')
})

test('holding: true only while a handled code is actually in front of the camera', () => {
  const gate = codeGate()
  gate.offer(['A'], 0)
  assert.equal(gate.holding(500), true)
  gate.offer([], 1200)
  assert.equal(gate.holding(1200), false)
})
