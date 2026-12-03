import type { CheckRow, Dimension, Fit, Model, Point, View } from "./types";

const fail = (message: string): never => {
  throw new Error(message);
};

const findView = (views: View[], id: unknown, what: string): View =>
  views.find((view) => view.id === id) || fail(what + ": unknown view " + id);

export const measureDimension = (dim: Dimension, view: View): number => {
  if (dim.kind === "linear")
    return Math.hypot(dim.b![0] - dim.a![0], dim.b![1] - dim.a![1]);
  if (dim.kind === "angle") {
    const angleOf = (point: Point) =>
      Math.atan2(point[1] - dim.vertex![1], point[0] - dim.vertex![0]);
    let diff = Math.abs(angleOf(dim.b!) - angleOf(dim.a!));
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    return diff;
  }
  const circle = view.entities.find((entity) => entity.id === dim.circle)!;
  return dim.kind === "radius" ? circle.r! : 2 * circle.r!;
};

export const dimensionStatus = (dim: Dimension, measured: number): string => {
  if (dim.source.status === "OPEN") return "blocked";
  const value = dim.kind === "angle" ? dim.valueRad! : dim.valueMm!;
  const within = dim.toleranceMm
    ? measured >= value + dim.toleranceMm.lower &&
      measured <= value + dim.toleranceMm.upper
    : Math.abs(measured - value) <= 1e-6 * Math.max(1, Math.abs(value));
  if (!within) return "fail";
  return dim.source.status === "CONFIRMED" ? "pass" : "unknown";
};

export const fitStatus = (
  fit: Fit,
  view: View,
  axisToleranceMm: number
): string => {
  if (fit.clearance.source.status === "OPEN") return "blocked";
  const shaft = view.entities.find((entity) => entity.id === fit.shaft)!;
  const bore = view.entities.find((entity) => entity.id === fit.bore)!;
  const clearance = bore.r! - shaft.r!;
  if (clearance < fit.clearance.minMm || clearance > fit.clearance.maxMm)
    return "fail";
  const centers = Math.hypot(
    bore.center![0] - shaft.center![0],
    bore.center![1] - shaft.center![1]
  );
  if (centers > axisToleranceMm) return "fail";
  return fit.clearance.source.status === "CONFIRMED" ? "pass" : "unknown";
};

export const collectSources = (
  model: Model
): Model["dimensions"][number]["source"][] => [
  ...model.dimensions.map((dimension) => dimension.source),
  ...model.datums.map((datum) => datum.source),
  ...model.controls.map((control) => control.source),
  ...model.notes.map((note) => note.source),
  ...model.items.map((item) => item.source),
  ...model.fits.map((fit) => fit.clearance.source),
];

export const checkRows = (model: Model): CheckRow[] => {
  const rows: CheckRow[] = [];
  const views = model.views;
  const balloonIds = new Set<string>();
  const balloonPairs = new Set<string>();
  let balloonsUnique = true;
  for (const balloon of model.balloons) {
    const pair = balloon.view + ":" + balloon.item;
    if (balloonIds.has(balloon.id) || balloonPairs.has(pair)) {
      balloonsUnique = false;
      break;
    }
    balloonIds.add(balloon.id);
    balloonPairs.add(pair);
  }
  rows.push({
    id: "balloon-unique",
    kind: "balloon-unique",
    status: balloonsUnique ? "pass" : "fail",
    detail: "Unique balloon ids and one balloon per item per view",
  });
  const itemNumbers = new Set(model.items.map((item) => item.item));
  const balloonMapped = model.balloons.every((balloon) =>
    itemNumbers.has(balloon.item)
  );
  rows.push({
    id: "balloon-item-map",
    kind: "balloon-item-map",
    status: balloonMapped ? "pass" : "fail",
    detail: "Every balloon references an item table entry",
  });
  rows.push({
    id: "dimension-membership",
    kind: "dimension-membership",
    status: "pass",
    detail: model.dimensions.length + " dimensions bound to declared views",
  });
  for (const dimension of model.dimensions) {
    const view = findView(views, dimension.view, "dimension " + dimension.id);
    const measured = measureDimension(dimension, view);
    const status = dimensionStatus(dimension, measured);
    const value =
      dimension.kind === "angle"
        ? (dimension.valueRad! * 180) / Math.PI + " deg"
        : dimension.valueMm! + " mm";
    const displayedMeasurement =
      dimension.kind === "angle" ? (measured * 180) / Math.PI : measured;
    rows.push({
      id: dimension.id,
      kind: "dimension-consistency",
      view: dimension.view,
      status,
      detail:
        "declared " +
        value +
        " vs measured " +
        Math.round(displayedMeasurement * 1000) / 1000 +
        (dimension.kind === "angle" ? " deg" : " mm"),
    });
    if (dimension.toleranceMm)
      rows.push({
        id: dimension.id,
        kind: "tolerance-source",
        view: dimension.view,
        status: dimension.source.status === "CONFIRMED" ? "pass" : "fail",
        detail: "Production tolerance requires CONFIRMED source",
      });
  }
  for (const control of model.controls) {
    const view = findView(views, control.view, "control " + control.id);
    const datumIds = new Set(
      model.datums
        .filter((datum) => datum.view === view.id)
        .map((datum) => datum.id)
    );
    const ok = (control.datums || []).every((datum) => datumIds.has(datum));
    rows.push({
      id: control.id,
      kind: "control-datums",
      view: control.view,
      status: ok ? "pass" : "fail",
      detail: "Feature control datums exist in the same view",
    });
  }
  for (const fit of model.fits) {
    const view = findView(views, fit.view, "fit " + fit.id);
    const shaft = view.entities.find((entity) => entity.id === fit.shaft)!;
    const bore = view.entities.find((entity) => entity.id === fit.bore)!;
    const clearance = bore.r! - shaft.r!;
    rows.push({
      id: fit.id,
      kind: "fit-geometry",
      view: fit.view,
      status: fitStatus(fit, view, model.axisToleranceMm),
      detail:
        "radial clearance " +
        Math.round(clearance * 1000) / 1000 +
        " mm in [" +
        fit.clearance.minMm +
        ", " +
        fit.clearance.maxMm +
        "] mm",
    });
  }
  for (const item of model.items) {
    if (item.source.status === "OPEN")
      rows.push({
        id: "item-" + item.item,
        kind: "item-source",
        status: "blocked",
        detail: "Item " + item.item + " has an OPEN source",
      });
  }
  rows.push({
    id: "content-completeness",
    kind: "content-completeness",
    status: model.items.length && model.balloons.length ? "pass" : "unknown",
    detail: "Item table and balloons required for production acceptance",
  });
  return rows;
};

export const aggregateStatus = (
  rows: CheckRow[],
  sources: ReturnType<typeof collectSources>
): string => {
  if (
    rows.some((row) => row.status === "blocked") ||
    sources.some((source) => source.status === "OPEN")
  )
    return "blocked";
  if (rows.some((row) => row.status === "fail")) return "fail";
  if (
    rows.some((row) => row.status === "unknown") ||
    sources.some((source) => source.status !== "CONFIRMED")
  )
    return "unknown";
  return "pass";
};
