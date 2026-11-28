import { MCP_MAX_INPUT_FRAME_BYTES } from "./constants";

export type InputFrame =
  | { kind: "line"; text: string }
  | { kind: "invalid-utf8" }
  | { kind: "too-large" };

const parseUtf8 = (bytes: Buffer): string | undefined => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

/** Incremental LF framing; only one bounded incomplete UTF-8 frame is retained. */
export class JsonLineDecoder {
  readonly #maxFrameBytes: number;
  #partial = Buffer.alloc(0);
  #discarding = false;

  constructor(maxFrameBytes: number = MCP_MAX_INPUT_FRAME_BYTES) {
    this.#maxFrameBytes = maxFrameBytes;
  }

  async push(
    chunk: Uint8Array,
    consume: (frame: InputFrame) => void | Promise<void>,
  ): Promise<void> {
    const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    let cursor = 0;
    while (cursor < bytes.length) {
      const newline = bytes.indexOf(0x0a, cursor);
      const end = newline < 0 ? bytes.length : newline;
      const segment = bytes.subarray(cursor, end);
      if (this.#discarding) {
        if (newline < 0) return;
        this.#discarding = false;
        this.#partial = Buffer.alloc(0);
        await consume({ kind: "too-large" });
        cursor = newline + 1;
        continue;
      }

      if (this.#partial.length + segment.length > this.#maxFrameBytes) {
        this.#partial = Buffer.alloc(0);
        if (newline < 0) {
          this.#discarding = true;
          return;
        }
        await consume({ kind: "too-large" });
        cursor = newline + 1;
        continue;
      }

      if (newline < 0) {
        if (segment.length)
          this.#partial = this.#partial.length
            ? Buffer.concat([this.#partial, segment])
            : Buffer.from(segment);
        return;
      }

      const line = this.#partial.length
        ? Buffer.concat([this.#partial, segment])
        : segment;
      this.#partial = Buffer.alloc(0);
      await this.#consumeLine(line, consume);
      cursor = newline + 1;
    }
  }

  async end(
    consume: (frame: InputFrame) => void | Promise<void>,
  ): Promise<void> {
    if (this.#discarding) {
      this.#discarding = false;
      this.#partial = Buffer.alloc(0);
      await consume({ kind: "too-large" });
      return;
    }
    if (!this.#partial.length) return;
    const line = this.#partial;
    this.#partial = Buffer.alloc(0);
    await this.#consumeLine(line, consume);
  }

  discard(): void {
    this.#partial = Buffer.alloc(0);
    this.#discarding = false;
  }

  async #consumeLine(
    bytes: Buffer,
    consume: (frame: InputFrame) => void | Promise<void>,
  ): Promise<void> {
    const line = bytes.at(-1) === 0x0d ? bytes.subarray(0, -1) : bytes;
    const text = parseUtf8(line);
    await consume(
      text === undefined ? { kind: "invalid-utf8" } : { kind: "line", text },
    );
  }
}
