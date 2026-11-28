import { createSnapshotStore } from "../persistence/snapshot-store.js";
import { createNativeAdapter } from "../shared/native-barrel.js";

export const run = () => [createSnapshotStore(), createNativeAdapter()];
