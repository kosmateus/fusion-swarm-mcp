#!/usr/bin/env node
import path from "node:path";
import { createSourceFence } from "../runtime/source";

// Pin executable bytes before loading the runtime and its transitive modules.
try {
  const source = createSourceFence(path.resolve(__dirname, "../.."));
  void import("./main.js")
    .then(({ main }) => {
      source.assert();
      return main(source);
    })
    .catch((error: unknown) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : "fs-cli failed"}\n`
      );
      process.exitCode = 1;
    });
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : "fs-cli failed"}\n`
  );
  process.exitCode = 1;
}
