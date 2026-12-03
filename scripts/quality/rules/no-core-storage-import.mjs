import path from "node:path";

const coreNames = new Set([
  "broker",
  "core",
  "engine",
  "requestidentity",
  "request-identity",
  "reference-worker",
  "reference-layout",
  "scheduler",
  "session",
  "state",
]);

const nonCoreNames = new Set([
  "adapter",
  "adapters",
  "ipc",
  "mcp",
  "native",
  "persistence",
  "python",
  "runtime",
  "storage",
  "store",
  "stores",
  "transport",
]);

const storageNames = new Set([
  "file-system",
  "filesystem",
  "fs",
  "persistence",
  "store",
  "storage",
  "stores",
]);

const storageFactoryNames = new Set([
  "createBrokerEvidenceStore",
  "createSnapshotStore",
]);

const fileSystemModules = new Set(["fs", "path"]);

const normalizeName = (name) =>
  name
    .replace(/\.[cm]?[jt]sx?$/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replaceAll("_", "-");

const moduleParts = (name) =>
  name.replaceAll("\\", "/").split("/").filter(Boolean).map(normalizeName);

const isStoragePath = (name) =>
  moduleParts(name).some(
    (part) =>
      storageNames.has(part) ||
      /(?:^|-)(?:file-system|filesystem|persistence|storage|stores?)(?:-|$)/.test(
        part
      )
  );

const isFileSystemModule = (name) => {
  const withoutNodePrefix = name.replace(/^node:/, "");
  return [...fileSystemModules].some(
    (moduleName) =>
      withoutNodePrefix === moduleName ||
      withoutNodePrefix.startsWith(`${moduleName}/`)
  );
};

const isCoreFile = (filename) => {
  const parts = moduleParts(path.relative(process.cwd(), filename));
  // Composition roots wire concrete ports even when their basename names a core.
  if (parts[0] === "src" && parts[1] === "composition") return false;
  if (parts.some((part) => nonCoreNames.has(part) || storageNames.has(part))) {
    return false;
  }
  return parts.some((part) => coreNames.has(part));
};

const importedNames = (node) => {
  if (node.type === "ImportDeclaration") {
    return node.specifiers.map((specifier) =>
      specifier.type === "ImportSpecifier"
        ? (specifier.imported.name ?? specifier.imported.value)
        : null
    );
  }
  if (
    node.type === "ExportNamedDeclaration" ||
    node.type === "ExportAllDeclaration"
  ) {
    return (
      node.specifiers?.flatMap((specifier) => {
        const names = [];
        if ("local" in specifier) {
          names.push(specifier.local.name ?? specifier.local.value);
        }
        if ("exported" in specifier) {
          names.push(specifier.exported.name ?? specifier.exported.value);
        }
        return names;
      }) ?? []
    );
  }
  return [];
};

const sourceText = (node) => {
  if (
    node.type === "ImportDeclaration" ||
    node.type === "ExportNamedDeclaration" ||
    node.type === "ExportAllDeclaration"
  ) {
    return node.source?.value;
  }
  if (node.type === "ImportExpression") {
    return node.source.value;
  }
  if (node.type === "TSImportType") {
    return node.argument.literal.value;
  }
  if (node.type === "TSImportEqualsDeclaration") {
    return node.moduleReference.type === "TSExternalModuleReference"
      ? node.moduleReference.expression.value
      : undefined;
  }
  return undefined;
};

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep broker core modules independent of filesystem and persistence adapters",
    },
    messages: {
      restricted:
        "Core modules must use ports instead of filesystem or persistence import '{{source}}'.",
    },
    schema: [],
  },
  create: (context) => {
    if (!isCoreFile(context.filename)) {
      return {};
    }

    const inspect = (node) => {
      const source = sourceText(node);
      const names = importedNames(node);
      const factoryName = names.find((name) => storageFactoryNames.has(name));
      const isTypeOnlyPersistencePort =
        moduleParts(source ?? "").at(-1) === "persistence" &&
        (node.importKind === "type" || node.exportKind === "type");
      if (
        typeof source === "string" &&
        !isTypeOnlyPersistencePort &&
        (isFileSystemModule(source) || isStoragePath(source) || factoryName)
      ) {
        context.report({
          node,
          messageId: "restricted",
          data: { source: factoryName ?? source },
        });
      }
    };

    return {
      ImportDeclaration: inspect,
      ExportNamedDeclaration: inspect,
      ExportAllDeclaration: inspect,
      ImportExpression: inspect,
      TSImportType: inspect,
      TSImportEqualsDeclaration: inspect,
    };
  },
};
