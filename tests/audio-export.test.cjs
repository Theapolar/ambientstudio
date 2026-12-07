const test = require('node:test');
const assert = require('node:assert/strict');
const { exportPlan, formatDuration, normalizeBuffer, audioBufferToWav, createMp3Loader, audioBufferToMp3 } = require('../audio-export.js');
const buffer = (...channels) => ({ numberOfChannels: channels.length, sampleRate: 44100,
    length: channels[0].length, getChannelData: c => channels[c] });

test('fits a one-minute voice after the intro and before the ending', () => {
    const plan = exportPlan({ length: 'voice', voiceDuration: 60, fadeIn: 6, fadeOut: 8, licensed: true });
    assert.equal(plan.duration, 74);
    assert.equal(plan.voiceClipped, false);
    assert.equal(formatDuration(plan.duration), '1 min 14 sec');
    assert.equal(exportPlan({ length: 'voice', voiceDuration: 60, licensed: true }).duration, 61);
});
test('free previews stay capped and warn about clipped narration', () => {
    const plan = exportPlan({ length: 'voice', voiceDuration: 60, fadeIn: 6, fadeOut: 8 });
    assert.equal(plan.duration, 60);
    assert.equal(plan.voiceClipped, true);
    assert.equal(exportPlan({ length: '600' }).duration, 60);
    assert.equal(exportPlan({ length: '600', licensed: true }).duration, 600);
});
test('rejects missing narration, invalid duration and excessive fades before allocation', () => {
    assert.throws(() => exportPlan({ length: 'voice' }), /Add a voice/);
    for (const length of ['', 'NaN', '-1', '3601', 'Infinity']) {
        assert.throws(() => exportPlan({ length, licensed: true }));
    }
    assert.throws(() => exportPlan({ length: '60', fadeIn: Infinity }));
    const plan = exportPlan({ length: '60', fadeIn: 60, fadeOut: 60 });
    assert.ok(plan.fadeIn + plan.fadeOut <= plan.duration);
});
test('WAV has correct header, interleaving, clipping and final partial chunk', async () => {
    const l = new Float32Array(262145), r = new Float32Array(l.length);
    l.set([-1, 1, 2]); r.set([0.5, -0.5, -2]); l[l.length - 1] = 0.25;
    const progress = [];
    const blob = await audioBufferToWav(buffer(l, r), p => progress.push(p));
    const bytes = await blob.arrayBuffer(), view = new DataView(bytes);
    assert.equal(Buffer.from(bytes, 0, 4).toString(), 'RIFF');
    assert.equal(view.getUint32(4, true), bytes.byteLength - 8);
    assert.equal(view.getUint16(22, true), 2);
    assert.equal(view.getUint32(24, true), 44100);
    assert.equal(view.getUint32(40, true), l.length * 4);
    assert.deepEqual([0,2,4,6,8,10].map(i => view.getInt16(44+i,true)), [-32768,16383,32767,-16384,32767,-32768]);
    assert.equal(view.getInt16(bytes.byteLength - 4, true), 8191);
    assert.equal(progress.at(-1), 1);
    assert.equal(progress.length, 2);
});
test('normalization preserves channel balance, reaches ceiling and handles silence', async () => {
    const l = new Float32Array([-0.5, 0.25]), r = new Float32Array([0.125, 0]);
    await normalizeBuffer(buffer(l, r));
    assert.ok(Math.abs(l[0] + 10 ** (-1/20)) < 1e-6);
    assert.equal(l[0] / r[0], -4);
    const silence = new Float32Array(3);
    await normalizeBuffer(buffer(silence));
    assert.deepEqual([...silence], [0,0,0]);
});
function loaderFixture(timeout=100) {
    const scripts = [];
    let encoder;
    const doc = { createElement: () => ({ remove() { this.removed = true; } }), head: { appendChild(s) { scripts.push(s); } } };
    return { scripts, setEncoder: value => encoder = value, load: createMp3Loader(doc, () => encoder, timeout) };
}
test('MP3 load times out, removes script and permits a successful retry', async () => {
    const f = loaderFixture(10);
    const first = f.load();
    assert.equal(f.load(), first);
    await assert.rejects(first, /choose WAV/);
    assert.equal(f.scripts[0].removed, true);
    const retry = f.load();
    assert.equal(f.scripts.length, 2);
    const encoder = { Mp3Encoder: function() {} };
    f.setEncoder(encoder); f.scripts[1].onload();
    assert.equal(await retry, encoder);
    assert.equal(await f.load(), encoder);
});
test('MP3 network errors and invalid script globals are retryable', async () => {
    const f = loaderFixture();
    const failed = f.load(); f.scripts[0].onerror(); await assert.rejects(failed);
    const invalid = f.load(); f.setEncoder({}); f.scripts[1].onload(); await assert.rejects(invalid);
    assert.equal(f.scripts[1].removed, true);
});
test('MP3 converts bounded blocks with correct channel samples and final flush', async () => {
    const calls = [];
    const lame = { Mp3Encoder: class {
        constructor(ch, sr, kbps) { assert.deepEqual([ch, sr, kbps], [2,44100,320]); }
        encodeBuffer(l, r) { calls.push([l, r]); return new Int8Array([1,2]); }
        flush() { return new Int8Array([3]); }
    } };
    const l = new Float32Array(1153).fill(1), r = new Float32Array(1153).fill(-1);
    const blob = await audioBufferToMp3(buffer(l, r), lame);
    assert.deepEqual(calls.map(c => c[0].length), [1152,1]);
    assert.equal(calls[0][0][0], 32767); assert.equal(calls[0][1][0], -32768);
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1,2,1,2,3]);
});
