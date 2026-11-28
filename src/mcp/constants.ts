export const MCP_PROTOCOL_VERSIONS = [
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
] as const;

export const MCP_MAX_INPUT_FRAME_BYTES = 10 * 1024 * 1024;
export const MCP_MAX_STDOUT_FRAME_BYTES = 8 * 1024 * 1024;
export const MCP_MAX_PENDING_REQUESTS = 4;
