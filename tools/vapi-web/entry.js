// Browser side of the Eunlor VAPI web-call driver. Bundled with esbuild at run
// time (src/adapters/vapi-web-driver.ts). Not shipped to any server.
import * as vapiModule from '@vapi-ai/web';

// CJS default interop differs between bundlers; accept either shape.
const Vapi = vapiModule.default?.default ?? vapiModule.default ?? vapiModule.Vapi;

const SR = 48000;
const ctx = new AudioContext({ sampleRate: SR });
const dest = ctx.createMediaStreamDestination();
const micTrack = dest.stream.getAudioTracks()[0];

// Daily and the VAPI SDK ask for a microphone. Give them the persona bus.
navigator.mediaDevices.getUserMedia = async () => new MediaStream([micTrack]);

let vapi;
let nextAt = 0;
const tapped = new WeakSet();

function emit(type, data) {
  window.__eunlorEvent(JSON.stringify({ type, at: Date.now(), data }));
}

function b64ToInt16(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
}

function int16ToB64(pcm) {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function tap(stream) {
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(1024, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  proc.onaudioprocess = (ev) => {
    const input = ev.inputBuffer.getChannelData(0);
    const ratio = Math.round(SR / 16000);
    const out = new Int16Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) {
      let sum = 0;
      for (let j = 0; j < ratio; j++) sum += input[i * ratio + j];
      const v = Math.max(-1, Math.min(1, sum / ratio));
      out[i] = Math.round(v * 32767);
    }
    const startedAt = Date.now() - Math.round((input.length / SR) * 1000);
    window.__eunlorFrame(int16ToB64(out), startedAt);
  };
  src.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);
}

// The VAPI SDK plays the agent through an <audio> element. Tap whatever stream
// it attaches (a muted/unattached WebRTC stream gives WebAudio no data in Chrome).
setInterval(() => {
  for (const el of document.querySelectorAll('audio')) {
    const stream = el.srcObject;
    if (!stream || tapped.has(stream) || stream.getAudioTracks().length === 0) continue;
    tapped.add(stream);
    tap(stream);
    emit('tap', { tracks: stream.getAudioTracks().length });
  }
}, 50);

window.eunlor = {
  async start({ publicKey, assistantId, maxSeconds }) {
    await ctx.resume();
    vapi = new Vapi(publicKey, undefined, {}, { audioSource: micTrack });
    for (const name of ['call-start', 'call-end', 'speech-start', 'speech-end']) {
      vapi.on(name, () => emit(name));
    }
    vapi.on('message', (m) => {
      if (m && (m.type === 'transcript' || m.type === 'conversation-update' || m.type === 'status-update')) {
        emit('message', m.type === 'conversation-update' ? { type: m.type, n: (m.conversation || []).length } : m);
      }
    });
    vapi.on('error', (e) => emit('error', { message: String((e && (e.message || e.errorMsg || e.error)) || JSON.stringify(e)).slice(0, 400) }));
    const overrides = maxSeconds ? { maxDurationSeconds: maxSeconds } : undefined;
    const call = await vapi.start(assistantId, overrides, undefined, undefined, undefined, { clientSideNoiseCancellationEnabled: false });
    return { callId: call && call.id ? String(call.id) : undefined };
  },

  /** Play 16-bit PCM into the call; resolves when the last sample has played. */
  async play(b64, sampleRate) {
    await ctx.resume();
    const pcm = b64ToInt16(b64);
    const f32 = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 32768;
    const buf = ctx.createBuffer(1, f32.length, sampleRate);
    buf.copyToChannel(f32, 0);
    const node = ctx.createBufferSource();
    node.buffer = buf;
    node.connect(dest);
    const at = Math.max(ctx.currentTime + 0.02, nextAt);
    node.start(at);
    nextAt = at + buf.duration;
    return new Promise((resolve) => {
      node.onended = () => resolve(Date.now());
    });
  },

  async stop() {
    try {
      await vapi?.stop();
    } catch {
      /* already ended */
    }
  },
};
emit('ready');
