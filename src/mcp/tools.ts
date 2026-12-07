const documentPinSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name"],
  anyOf: [
    { required: ["creationId"], not: { required: ["version"] } },
    { required: ["fileId"] },
  ],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 1024 },
    creationId: { type: "string", minLength: 1, maxLength: 256 },
    fileId: { type: "string", minLength: 1, maxLength: 1024 },
    version: { type: "integer", minimum: 1 },
  },
} as const;

export const cadOperationTool = {
  name: "execute_cad",
  description:
    "Submit a registered CAD operation for host-side compilation and admission. Supply operation data, never Python or typing context. Use the returned requestId to read its job.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["requestId", "operation", "data", "document"],
    properties: {
      requestId: { type: "string", minLength: 1, maxLength: 256 },
      operation: { type: "string", minLength: 1, maxLength: 256 },
      data: {},
      document: documentPinSchema,
      timeoutMs: { type: "integer", minimum: 1, maximum: 2_147_483_647 },
    },
  },
} as const;

export const tools = [
  {
    name: "discover_open_documents",
    description:
      "Read the current Fusion application's open document identities through the shared broker queue. This fixed read-only command accepts no CAD source, document pin, or scope override.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "cloud_file_inspect",
    description:
      "Read exact cloud file identity, version and selected DataFile metadata through the shared Fusion application queue. This read-only command does not require the file to be open.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId", "fileId", "projectId"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
        fileId: { type: "string", minLength: 1, maxLength: 1024 },
        projectId: { type: "string", minLength: 1, maxLength: 1024 },
        version: { type: "integer", minimum: 1 },
        fields: {
          type: "array",
          uniqueItems: true,
          items: { type: "string", enum: ["latest", "parents", "children"] },
        },
        maxReferences: {
          type: "integer",
          minimum: 1,
          maximum: 10000,
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "fmcad_cad_capabilities_probe",
    description:
      "Request one read-only Fusion SDK capability observation through the shared broker for a catalogued operation and exact document pin.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["data", "doc"],
      anyOf: [{ required: ["docId"] }, { required: ["docFileId"] }],
      properties: {
        data: {
          type: "object",
          additionalProperties: false,
          required: ["capabilityId"],
          properties: {
            capabilityId: {
              type: "string",
              minLength: 1,
              maxLength: 128,
              pattern: "^[a-z][a-z0-9_.-]{0,127}$",
            },
          },
        },
        doc: { type: "string", minLength: 1, maxLength: 1024 },
        docId: { type: "string", minLength: 1, maxLength: 256 },
        docFileId: { type: "string", minLength: 1, maxLength: 1024 },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "fmcad_cad_capabilities_inspect",
    description:
      "Search the registered fmcad operation catalog and cad-v1 helpers offline, with prerequisites, limitations and catalog examples.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["data"],
      properties: {
        data: {
          type: "object",
          additionalProperties: false,
          properties: {
            query: { type: "string", maxLength: 256 },
            limit: { type: "integer", minimum: 1, maximum: 100 },
            offset: { type: "integer", minimum: 0, maximum: 1_000_000 },
          },
        },
        doc: { type: "string", minLength: 1 },
        docId: { type: "string", minLength: 1 },
        docFileId: { type: "string", minLength: 1 },
        component: { type: "string", minLength: 1 },
        projectId: { type: "string", minLength: 1 },
        purpose: { type: "string", maxLength: 1000 },
        preview: { type: "boolean" },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "run_coordinator",
    description:
      "Run a registered coordinator. Operations such as reference.layout write local artifacts; effects depend on the operation. Read-only child status uses the shared broker without document activation or save.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["operationId", "input"],
      properties: {
        operationId: { type: "string", minLength: 1, maxLength: 128 },
        input: { type: "object" },
      },
    },
    annotations: { readOnlyHint: false },
  },
  {
    name: "execute_python",
    description:
      "Submit Python code for an exact Fusion document through the shared broker.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["code", "document"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
        code: { type: "string", minLength: 1, maxLength: 1_048_576 },
        document: documentPinSchema,
        timeoutMs: {
          type: "integer",
          minimum: 1,
          maximum: 2_147_483_647,
        },
        resultMode: { type: "string", enum: ["capture", "none"] },
        activateDocument: { type: "boolean" },
        documentBinding: {
          type: "string",
          enum: ["__swarm_document__"],
          description:
            "Pass the checked target handle in caller globals; requires activateDocument: false.",
        },
      },
    },
  },
  {
    name: "get_request",
    description: "Read a request owned by this MCP transport session.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
  {
    name: "cancel_request",
    description:
      "Ask the broker to cancel a request; this does not abort its transport.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
  {
    name: "queue_status",
    description: "Read the shared broker queue status.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "pause_queue",
    description: "Pause broker admission.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
  {
    name: "resume_queue",
    description: "Resume broker admission.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
] as const;
