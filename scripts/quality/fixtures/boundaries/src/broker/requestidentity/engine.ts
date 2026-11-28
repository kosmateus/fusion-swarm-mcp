import { readFile } from "node:fs";
import { join } from "node:path";
import { createBrokerEvidenceStore } from "./concrete.js";

export type FileSystemStats = import("node:fs").Stats;
export { createBrokerEvidenceStore as evidenceStore } from "./concrete.js";

export const storageImports = [readFile, join, createBrokerEvidenceStore];
