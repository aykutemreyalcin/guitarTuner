class InputProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._last = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      const ch = input[0]; // 128 frames
      // Copy to transferable buffer
      const out = new Float32Array(ch.length);
      out.set(ch);
      this.port.postMessage(out, [out.buffer]);
    }
    return true;
  }
}

registerProcessor('input-processor', InputProcessor);

