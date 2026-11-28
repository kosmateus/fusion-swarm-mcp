import { createNativeAdapter } from "../native/adapter.js";
import type { NativeAdapter } from "../native/adapter.js";

export interface BrokerPort {
  execute(): void;
  attach(adapter: NativeAdapter): void;
}

export const invalidAdapterDependency = createNativeAdapter;
