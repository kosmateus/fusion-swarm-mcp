const isStaticString = (node) =>
  node?.type === "Literal" && typeof node.value === "string";

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Reject unresolved dynamic imports and require calls in source modules",
    },
    messages: {
      dynamicImport:
        "Dynamic imports in source modules must use a string literal so architecture boundaries can be checked.",
      require:
        "require() is unsupported in source modules because Madge cannot enforce architecture boundaries for it.",
    },
    schema: [],
  },
  create: (context) => {
    const filename = context.filename.replaceAll("\\", "/");
    if (!filename.includes("/src/") && !filename.includes("/runtime/")) {
      return {};
    }

    return {
      ImportExpression: (node) => {
        if (!isStaticString(node.source)) {
          context.report({ node, messageId: "dynamicImport" });
        }
      },
      CallExpression: (node) => {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require"
        ) {
          context.report({ node, messageId: "require" });
        }
      },
    };
  },
};
