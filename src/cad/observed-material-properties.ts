import type { DocumentPin, JsonValue } from "../contracts";
import { createCadRuntime } from "./compiler";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "./observed-advance";
import {
  cadStylePropertyObservedPlan,
  cadStylePropertyValueDefinitions,
  cadStylePropertyValueSources,
  cadStylePropertyValueTypingSources,
  decodeCadStylePropertyObservation,
  type CadStylePropertyObservation,
} from "./methods/shared/style-properties";
import type { CadMethodModule, PreparedCadOperation } from "./types";
import type { CadObservedBuildFence } from "./observed-build";

export const cadObservedMaterialPropertiesOperation =
  "material.properties.observed";

const observeOperation = "internal.material.properties.observe";
const projectOperation = "internal.material.properties.project";

interface ResourceTarget {
  readonly resourceId: string;
  readonly resourceName: string;
}

interface ProjectionInput extends ResourceTarget {
  readonly observation: CadStylePropertyObservation;
}

const invalid = (): never => {
  throw new TypeError("Invalid observed material-properties input.");
};

const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactRecord = (
  value: JsonValue,
  keys: readonly string[]
): { readonly [key: string]: JsonValue } => {
  if (
    !record(value) ||
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    return invalid();
  return value;
};

const resourceTarget = (value: JsonValue): ResourceTarget => {
  const target = exactRecord(value, ["resourceId", "resourceName"]);
  const resourceId = target["resourceId"];
  const resourceName = target["resourceName"];
  if (
    typeof resourceId !== "string" ||
    !resourceId.trim() ||
    typeof resourceName !== "string" ||
    !resourceName.trim()
  )
    return invalid();
  return { resourceId, resourceName };
};

const documentCreationId = (document: DocumentPin): string => {
  const creationId = document.creationId;
  if (
    typeof creationId !== "string" ||
    !creationId.trim() ||
    creationId.length > 256
  )
    return invalid();
  return creationId;
};

const projectionInput = (
  data: JsonValue,
  creationId: string
): ProjectionInput => {
  const value = exactRecord(data, [
    "resourceId",
    "resourceName",
    "observation",
  ]);
  const target = resourceTarget({
    resourceId: value["resourceId"]!,
    resourceName: value["resourceName"]!,
  });
  const observation = decodeCadStylePropertyObservation(
    value["observation"],
    creationId
  );
  if (
    observation.resourceId !== target.resourceId ||
    observation.resourceName !== target.resourceName
  )
    return invalid();
  return { ...target, observation };
};

const observationValue = (
  result: JsonValue,
  expectedCreationId: string,
  target: ResourceTarget
): CadStylePropertyObservation => {
  if (
    !record(result) ||
    typeof result["stdout"] !== "string" ||
    result["stderr"] !== "" ||
    result["returnValue"] !== null
  )
    return invalid();
  const observation = decodeCadStylePropertyObservation(
    JSON.parse(result["stdout"]) as unknown,
    expectedCreationId
  );
  if (
    observation.resourceId !== target.resourceId ||
    observation.resourceName !== target.resourceName
  )
    return invalid();
  return observation;
};

const wrapperDocument = (): string =>
  '_cad_style_property_document = _cad_cast("adsk.core.Document", globals()["__swarm_document__"])';

const methods: readonly CadMethodModule[] = [
  {
    operation: observeOperation,
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: [
      "_cad_style_property_owned_resource",
      "_cad_style_property_resource_shape",
    ],
    conditions: {},
    definitions: cadStylePropertyValueDefinitions,
    sources: cadStylePropertyValueSources,
    typeCheckSources: cadStylePropertyValueTypingSources,
    buildWrapper: ({ data, document }) => {
      const { resourceId, resourceName } = resourceTarget(data);
      const creationId = documentCreationId(document);
      return [
        wrapperDocument(),
        `(_cad_style_property_resource, _cad_style_property_materials, _cad_style_property_design) = _cad_style_property_owned_resource(_cad_style_property_document, ${JSON.stringify(creationId)}, ${JSON.stringify(resourceId)}, ${JSON.stringify(resourceName)})`,
        `_cad_style_property_observation = _cad_style_property_resource_shape(_cad_style_property_document, _cad_style_property_resource, ${JSON.stringify(creationId)})`,
        `(_cad_style_property_final_resource, _cad_style_property_final_materials, _) = _cad_style_property_owned_resource(_cad_style_property_document, ${JSON.stringify(creationId)}, ${JSON.stringify(resourceId)}, ${JSON.stringify(resourceName)}, _cad_style_property_design)`,
        "if _cad_style_property_final_resource != _cad_style_property_resource or _cad_style_property_final_materials != _cad_style_property_materials:",
        '    raise RuntimeError("Observed material ownership changed.")',
        "import json",
        "print(json.dumps(_cad_style_property_observation, allow_nan=False))",
        "",
      ].join("\n");
    },
  },
  {
    operation: projectOperation,
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: ({ data, document }) => {
      const target = projectionInput(data, documentCreationId(document));
      return cadStylePropertyObservedPlan(
        target.observation,
        documentCreationId(document)
      ).roots;
    },
    conditions: {},
    definitions: cadStylePropertyValueDefinitions,
    sources: cadStylePropertyValueSources,
    typeCheckSources: cadStylePropertyValueTypingSources,
    buildWrapper: ({ data, document }) => {
      const creationId = documentCreationId(document);
      const target = projectionInput(data, creationId);
      const plan = cadStylePropertyObservedPlan(target.observation, creationId);
      return [
        wrapperDocument(),
        plan.code("_cad_style_property_document").trimEnd(),
        "import json",
        "print(json.dumps(_mcp_result, allow_nan=False))",
        "",
      ].join("\n");
    },
  },
];

const runtimeFor = (sourceRoot: string) =>
  createCadRuntime({
    sourceRoot,
    methods,
    detachTypeCheckSources: true,
  });

const preparedStep = (
  runtime: ReturnType<typeof runtimeFor>,
  root: CadObservedRoot,
  operation: string,
  data: JsonValue,
  index: number
): PreparedCadOperation =>
  runtime.prepare({
    operation,
    data,
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });

export const createCadObservedMaterialPropertiesPlanner = (options: {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}): CadObservedPlanner => {
  const runtime = runtimeFor(options.sourceRoot);
  return {
    currentBuildId: () => options.build.currentBuildId(),
    withBuild: (buildId, admit) => options.build.withBuild(buildId, admit),
    next: (root, observations) => {
      if (root.input.operation !== cadObservedMaterialPropertiesOperation)
        return invalid();
      const target = resourceTarget(root.input.data);
      const creationId = documentCreationId(root.input.document);
      if (observations.length === 0)
        return {
          kind: "observe",
          prepared: preparedStep(
            runtime,
            root,
            observeOperation,
            {
              resourceId: target.resourceId,
              resourceName: target.resourceName,
            },
            0
          ),
        };
      if (observations.length !== 1) return invalid();
      const bound = observationValue(observations[0]!, creationId, target);
      const observationData: JsonValue = {
        documentCreationId: bound.documentCreationId,
        resourceId: bound.resourceId,
        resourceName: bound.resourceName,
        propertyCount: bound.propertyCount,
        properties: bound.properties.map((shape) => ({
          id: shape.id,
          name: shape.name,
          type: shape.type,
          pythonClass: shape.pythonClass,
          objectType: shape.objectType,
          units: shape.units,
          texture: shape.texture,
          limits: shape.limits,
          valueShape: shape.valueShape,
          valueClass: shape.valueClass,
          valueObjectType: shape.valueObjectType,
          valueObjectTypePresent: shape.valueObjectTypePresent,
        })),
      };
      return {
        kind: "execute",
        prepared: preparedStep(
          runtime,
          root,
          projectOperation,
          {
            resourceId: target.resourceId,
            resourceName: target.resourceName,
            observation: observationData,
          },
          1
        ),
      };
    },
  };
};
