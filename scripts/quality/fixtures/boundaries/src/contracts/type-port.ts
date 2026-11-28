import type { NativeAdapter } from "../native/adapter.js";

export interface NativePort {
  attach(adapter: NativeAdapter): void;
}
