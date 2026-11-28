import type { CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "./shared/entity-query";

export const cadMethod: CadMethodModule = {
  operation: "entity.find",
  roots: [
    "_entity_find",
    "_cad_document_target",
    "_cad_document_design",
    "_cad_entity_query_context",
    "_entity_resolve_reference",
  ],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
    {
      symbol: "_entity_find",
      sourceId: "entity.find.handler",
      dependencies: [
        { symbol: "_entity_query" },
        { symbol: "_entity_json_object" },
        { symbol: "_cad_unique" },
        { symbol: "_cad_cast" },
      ],
    },
  ],
  sources: [
    ...cadDocumentSources,
    ...cadEntityContextSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
    {
      id: "entity.find.handler",
      filename: "src/cad/methods/entity-find.py",
      symbol: "_entity_find",
    },
  ],
  typingSources: [
    ...cadDocumentTypingSources,
    ...cadEntityContextTypingSources,
    ...cadEntityQueryTypingSources,
  ],
  buildWrapper: ({ data, document }) => {
    const input = JSON.stringify({ data, document });
    return [
      "import adsk.core",
      `request = _cad_cast('dict[str, object]', json.loads(${JSON.stringify(input)}))`,
      "app = _cad_cast('_CadApplication', adsk.core.Application.get())",
      "document_pin = _cad_cast('dict[str, object]', request['document'])",
      "doc = _cad_cast('adsk.core.Document', _cad_document_target(app, document_pin))",
      "design = _cad_document_design(_cad_cast('_CadDocument', doc))",
      "ctx = _cad_entity_query_context(doc, design, _entity_resolve_reference)",
      "result = _entity_find(ctx, _cad_cast('JsonObject', request['data']))",
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
