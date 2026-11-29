import type { CadMethodModule } from "../types";
import { cadMethod as parameterDependenciesMethod } from "./param-dependencies";

export const cadMethod: CadMethodModule = {
  ...parameterDependenciesMethod,
  operation: "feature.dependencies",
  resultMode: "none",
};
