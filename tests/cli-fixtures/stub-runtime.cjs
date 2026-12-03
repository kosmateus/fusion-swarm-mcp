const Module = require("node:module");
const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (request === "../runtime/broker") {
    return {
      startBrokerRuntime: (options) =>
        new Promise(() => {
          process.stdout.write(
            JSON.stringify({
              directory: options.directory,
              startPaused: options.startPaused,
            }) + "\n",
            () => process.exit(0)
          );
        }),
    };
  }
  return Reflect.apply(originalLoad, this, [request, parent, isMain]);
};
