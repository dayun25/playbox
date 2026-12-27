/**
 * 程序化生成 5 个无版权轻量 WAV 短音效（22050Hz 16-bit Mono PCM）
 * 运行方式：node scripts/generate-audio.js
 */

const fs = require('fs');
const path = require('path');

const SAMPLE_RATE = 22050;
const OUT_DIR = path.join(__dirname, '..', 'src', 'static', 'audio');

/**
 * @param {Float32Array} samples 范围 [-1, 1]
 * @returns {Buffer}
 */
function encodeWav(samples) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = SAMPLE_RATE * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

/**
 * 合成多段音符
 * @param {Array<{ start: number, dur: number, freq: number, freqEnd?: number, gain?: number, harmonic?: number }>} notes
 * @param {number} totalDurSec
 */
function synthesize(notes, totalDurSec) {
  const totalSamples = Math.ceil(totalDurSec * SAMPLE_RATE);
  const out = new Float32Array(totalSamples);

  for (const n of notes) {
    const startIdx = Math.floor(n.start * SAMPLE_RATE);
    const len = Math.floor(n.dur * SAMPLE_RATE);
    const gain = n.gain ?? 0.55;
    const harmonic = n.harmonic ?? 0.18;
    const freqEnd = n.freqEnd ?? n.freq;
    let phase = 0;

    for (let i = 0; i < len && startIdx + i < totalSamples; i++) {
      const t = i / len;
      const freq = n.freq + (freqEnd - n.freq) * t;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;

      // 柔和起音 + 指数衰减包络，避免爆音
      const attack = Math.min(1, i / (SAMPLE_RATE * 0.008));
      const decay = Math.exp(-t * 4.2);
      const env = attack * decay;

      const wave =
        Math.sin(phase) +
        harmonic * Math.sin(phase * 2) +
        (harmonic * 0.4) * Math.sin(phase * 3);
      out[startIdx + i] += wave * gain * env;
    }
  }

  // 软限幅
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.tanh(out[i]);
  }
  return out;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const specs = {
    'countdown.wav': synthesize(
      [{ start: 0, dur: 0.14, freq: 659.25, gain: 0.6, harmonic: 0.15 }],
      0.16
    ),
    'correct.wav': synthesize(
      [
        { start: 0, dur: 0.13, freq: 880, gain: 0.55, harmonic: 0.2 },
        { start: 0.08, dur: 0.22, freq: 1318.5, gain: 0.62, harmonic: 0.22 }
      ],
      0.32
    ),
    // Match the two short cues over the same 400 ms K-weighted window.
    // Apply gain after the soft limiter to retain the original skip timbre.
    'skip.wav': synthesize(
      [{ start: 0, dur: 0.2, freq: 480, freqEnd: 290, gain: 0.55, harmonic: 0.12 }],
      0.22
    ).map(sample => sample * 1.6705),
    'tick.wav': synthesize(
      [{ start: 0, dur: 0.065, freq: 1180, freqEnd: 920, gain: 0.5, harmonic: 0.25 }],
      0.08
    ),
    'finish.wav': synthesize(
      [
        { start: 0, dur: 0.14, freq: 523.25, gain: 0.52 },
        { start: 0.11, dur: 0.14, freq: 659.25, gain: 0.55 },
        { start: 0.22, dur: 0.14, freq: 783.99, gain: 0.58 },
        { start: 0.33, dur: 0.32, freq: 1046.5, gain: 0.65, harmonic: 0.25 }
      ],
      0.68
    )
  };

  for (const [filename, samples] of Object.entries(specs)) {
    const filePath = path.join(OUT_DIR, filename);
    const wav = encodeWav(samples);
    fs.writeFileSync(filePath, wav);
    console.log(`Generated ${filename} (${(wav.length / 1024).toFixed(1)} KB)`);
  }
}

main();
