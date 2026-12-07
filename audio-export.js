/* Audio export helpers. No audio leaves the browser. */
(function (root) {
    'use strict';
    const yieldToUI = () => new Promise(resolve => setTimeout(resolve, 0));
    const CHUNK = 262144;

    function formatDuration(seconds) {
        const total = Math.ceil(seconds);
        const minutes = Math.floor(total / 60);
        return `${minutes ? `${minutes} min` : ''}${total % 60 ? `${minutes ? ' ' : ''}${total % 60} sec` : ''}` || '0 sec';
    }

    function exportPlan({ length, voiceDuration = 0, fadeIn = 0, fadeOut = 0, licensed = false }) {
        fadeIn = Math.max(0, Number(fadeIn) || 0);
        fadeOut = Math.max(0, Number(fadeOut) || 0);
        if (!Number.isFinite(fadeIn) || !Number.isFinite(fadeOut) || fadeIn > 60 || fadeOut > 60) {
            throw new Error('Choose fades between 0 and 60 seconds.');
        }
        if (length === 'voice' && !(voiceDuration > 0 && Number.isFinite(voiceDuration))) {
            throw new Error('Add a voice recording to use “Fit voice + fades”.');
        }
        const requested = length === 'voice'
            ? Math.ceil(Math.max(fadeIn, 0.3) + voiceDuration + fadeOut)
            : Number(length);
        if (!Number.isFinite(requested) || requested <= 0 || requested > 3600) {
            throw new Error('Choose an export length up to 60 minutes.');
        }
        const duration = licensed ? requested : Math.min(60, requested);
        // Keep the intro and ending from overlapping on short renders.
        fadeIn = Math.min(fadeIn, Math.max(0, duration - 0.3));
        fadeOut = Math.min(fadeOut, duration - fadeIn);
        return {
            duration, fadeIn, fadeOut,
            voiceClipped: voiceDuration > 0 && Math.max(fadeIn, 0.3) + voiceDuration > duration,
            preview: !licensed,
            wavMB: duration * 44100 * 4 / 1048576
        };
    }

    async function normalizeBuffer(buffer, targetDb = -1, onProgress = () => {}) {
        let peak = 0;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
        for (let c = 0; c < channels.length; c++) {
            const data = channels[c];
            for (let start = 0; start < data.length; start += CHUNK) {
                for (let i = start; i < Math.min(start + CHUNK, data.length); i++) peak = Math.max(peak, Math.abs(data[i]));
                onProgress((c + Math.min(start + CHUNK, data.length) / data.length) / channels.length / 2);
                await yieldToUI();
            }
        }
        if (peak > 0) {
            const gain = Math.pow(10, targetDb / 20) / peak;
            for (let c = 0; c < channels.length; c++) {
                const data = channels[c];
                for (let start = 0; start < data.length; start += CHUNK) {
                    for (let i = start; i < Math.min(start + CHUNK, data.length); i++) data[i] *= gain;
                    onProgress(0.5 + (c + Math.min(start + CHUNK, data.length) / data.length) / channels.length / 2);
                    await yieldToUI();
                }
            }
        }
        onProgress(1);
    }

    async function audioBufferToWav(buffer, onProgress = () => {}) {
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
        const blockAlign = channels.length * 2;
        const dataSize = buffer.length * blockAlign;
        const header = new ArrayBuffer(44);
        const view = new DataView(header);
        const str = (off, s) => Array.from(s).forEach((ch, i) => view.setUint8(off + i, ch.charCodeAt(0)));
        str(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true); str(8, 'WAVE');
        str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
        view.setUint16(22, channels.length, true); view.setUint32(24, buffer.sampleRate, true);
        view.setUint32(28, buffer.sampleRate * blockAlign, true); view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, dataSize, true);
        const parts = [header];
        for (let start = 0; start < buffer.length; start += CHUNK) {
            const end = Math.min(start + CHUNK, buffer.length);
            const chunk = new DataView(new ArrayBuffer((end - start) * blockAlign));
            let off = 0;
            for (let i = start; i < end; i++) {
                for (const channel of channels) {
                    const s = Math.max(-1, Math.min(1, channel[i]));
                    chunk.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
                    off += 2;
                }
            }
            parts.push(chunk.buffer);
            onProgress(end / buffer.length);
            await yieldToUI();
        }
        return new Blob(parts, { type: 'audio/wav' });
    }

    // A failed or stalled load must be retryable on the next click.
    function createMp3Loader(doc, getEncoder, timeoutMs = 15000) {
        let pending = null;
        return function loadMp3() {
            const ready = getEncoder();
            if (ready && typeof ready.Mp3Encoder === 'function') return Promise.resolve(ready);
            if (pending) return pending;
            pending = new Promise((resolve, reject) => {
                const script = doc.createElement('script');
                let settled = false;
                const finish = error => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    script.onload = script.onerror = null;
                    if (error) { script.remove(); reject(error); }
                    else resolve(getEncoder());
                };
                const failure = () => new Error('MP3 encoder could not load. Check your connection and retry, or choose WAV.');
                const timer = setTimeout(() => finish(failure()), timeoutMs);
                script.src = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
                script.onload = () => finish(getEncoder() && typeof getEncoder().Mp3Encoder === 'function' ? null : failure());
                script.onerror = () => finish(failure());
                doc.head.appendChild(script);
            }).catch(error => { pending = null; throw error; });
            return pending;
        };
    }

    async function audioBufferToMp3(buffer, lame, onProgress = () => {}) {
        const numCh = Math.min(2, buffer.numberOfChannels);
        const enc = new lame.Mp3Encoder(numCh, buffer.sampleRate, 320);
        const left = buffer.getChannelData(0);
        const right = numCh > 1 ? buffer.getChannelData(1) : left;
        const block = 1152;
        const parts = [];
        const toInt16 = (data, start, end) => {
            const out = new Int16Array(end - start);
            for (let i = start; i < end; i++) {
                const s = Math.max(-1, Math.min(1, data[i]));
                out[i - start] = s < 0 ? s * 0x8000 : s * 0x7fff;
            }
            return out;
        };
        for (let i = 0; i < buffer.length; i += block) {
            const end = Math.min(i + block, buffer.length);
            const l16 = toInt16(left, i, end);
            const chunk = numCh > 1 ? enc.encodeBuffer(l16, toInt16(right, i, end)) : enc.encodeBuffer(l16);
            if (chunk.length) parts.push(new Int8Array(chunk));
            if (i % (block * 50) === 0) {
                onProgress(i / buffer.length);
                await yieldToUI();
            }
        }
        const end = enc.flush();
        if (end.length) parts.push(new Int8Array(end));
        onProgress(1);
        return new Blob(parts, { type: 'audio/mpeg' });
    }

    const api = { formatDuration, exportPlan, normalizeBuffer, audioBufferToWav, createMp3Loader, audioBufferToMp3 };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.AudioExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
