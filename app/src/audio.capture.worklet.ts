declare const AudioWorkletProcessor: new () => { port: MessagePort };
declare function registerProcessor(name: string, processor: new () => unknown): void;

class KajiAudioCapture extends AudioWorkletProcessor {
  private chunk = new Float32Array(512);
  private used = 0;

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const samples = inputs[0]?.[0];
    if (samples?.length) {
      let offset = 0;
      while (offset < samples.length) {
        const count = Math.min(this.chunk.length - this.used, samples.length - offset);
        this.chunk.set(samples.subarray(offset, offset + count), this.used);
        offset += count;
        this.used += count;
        if (this.used === this.chunk.length) {
          this.port.postMessage(this.chunk, [this.chunk.buffer]);
          this.chunk = new Float32Array(512);
          this.used = 0;
        }
      }
    }
    for (const channel of outputs[0] ?? []) channel.fill(0);
    return true;
  }
}

registerProcessor('kaji-audio-capture', KajiAudioCapture);
