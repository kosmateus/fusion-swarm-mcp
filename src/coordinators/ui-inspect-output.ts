import { createHash, randomUUID } from "node:crypto";
import type { UiSnapshot } from "./ui-snapshot";

export interface UiInspectProbeIdentity {
  readonly name: string;
  readonly creationId?: string | null;
  readonly fileId?: string | null;
  readonly isSaved?: boolean;
  readonly isModified?: boolean;
  readonly isActive?: boolean;
}

export interface UiInspectProbeCommand {
  readonly id: string;
  readonly isNative?: boolean | null;
  readonly name?: string | null;
}

export interface UiInspectProbeEvidence {
  readonly identity?: UiInspectProbeIdentity;
  readonly identityPinned?: boolean;
  readonly activeCommand?: UiInspectProbeCommand | null;
  readonly fusionVersion?: string | null;
}

interface UiInspectControl {
  readonly windowHandle: number;
  readonly containerKey: string;
  readonly runtimeId: readonly string[];
  readonly parentPath: readonly string[];
  readonly automationId: string;
  readonly name: string;
  readonly controlType: string;
  readonly className: string;
  readonly enabled: boolean;
  readonly offscreen: boolean;
  readonly isPassword: boolean;
  readonly invokeAvailable: boolean;
  readonly isModal: boolean | null;
  readonly semanticRole: null;
  readonly fingerprint: string;
  readonly containerRef: string;
  readonly controlRef: string;
}

export interface UiInspectWindow {
  readonly handle: number;
  readonly className: string;
  readonly title: string;
  readonly isMain: boolean;
  readonly isModal: boolean | null;
  readonly ownerHandle: number;
  readonly containerRef: string;
  readonly containerRefs: readonly string[];
  readonly controls: readonly UiInspectControl[];
}

interface UiProfile {
  readonly intent: string;
  readonly action: "confirm" | "cancel" | "dismiss";
  readonly commandId?: string;
  readonly titleAutomationId?: string;
  readonly messageAutomationId?: string;
  readonly buttonAutomationId: string;
  readonly dialogClass?: string;
  readonly existingTargetOnly?: boolean;
  readonly preservesUnderlyingFailure?: boolean;
  readonly localized?: Readonly<
    Record<
      string,
      {
        readonly title?: string;
        readonly message?: string;
        readonly button: string;
      }
    >
  >;
}

interface UiQualification {
  readonly profileId: string;
  readonly fusionVersion: string;
  readonly osBuild: string;
  readonly locale: string;
  readonly commandIds?: readonly string[];
}

export interface UiInspectProfileCandidate {
  readonly profileId: string;
  readonly intent: string;
  readonly action: string;
  readonly matchingMethod: string;
  readonly languageIndependent: boolean;
  readonly actualLocale: string | null;
  readonly qualified: boolean;
  readonly qualification: UiQualification | null;
  readonly controlRef: string | null;
  readonly controlName?: string;
  readonly controlType?: string;
  readonly automationId?: string;
  readonly containerRef?: string;
  readonly preservesUnderlyingFailure?: boolean;
  readonly requiredCommandId?: string | null;
  readonly nativeCommandId?: string | null;
  readonly commandIds?: readonly string[];
}

const profiles: Readonly<Record<string, UiProfile>> = Object.freeze({
  "update-all-latest": Object.freeze({
    intent: "confirmRequestedUpdate",
    action: "confirm",
    commandId: "UpdateAllLatestCmd",
    titleAutomationId: "QTApplication.Nu::QTMessageBox.titleLabel",
    messageAutomationId: "QTApplication.Nu::QTMessageBox.messageLabel",
    buttonAutomationId:
      "QTApplication.Nu::QTMessageBox.standardActions.qt_msgbox_buttonbox.QPushButton",
    localized: {
      pl: {
        title: "Aktualizuj wszystko do najnowszej wersji",
        message: "Spowoduje to zaktualizowanie wszystkich komponent",
        button: "Uaktualnij wszystko",
      },
    },
  }),
  "existing-target-save": Object.freeze({
    intent: "confirmRequestedSave",
    action: "confirm",
    dialogClass: "Nu::QTPLM360LabelDescriptionDialog",
    buttonAutomationId:
      "QTApplication.Nu::QTPLM360LabelDescriptionDialog.QPushButton",
    localized: { pl: { button: "OK" } },
    existingTargetOnly: true,
  }),
  "known-version-error": Object.freeze({
    intent: "dismissKnownInfo",
    action: "dismiss",
    titleAutomationId: "QTApplication.Nu::QTMessageBox.titleLabel",
    messageAutomationId: "QTApplication.Nu::QTMessageBox.messageLabel",
    buttonAutomationId:
      "QTApplication.Nu::QTMessageBox.standardActions.qt_msgbox_buttonbox.QPushButton",
    localized: { pl: { message: "innej wersji", button: "OK" } },
    preservesUnderlyingFailure: true,
  }),
});

const qualifications: Readonly<Record<string, UiQualification>> = Object.freeze(
  {
    "update-all-latest": Object.freeze({
      profileId: "update-all-latest",
      fusionVersion: "2705.1.25",
      osBuild: "10.0.26200.0",
      locale: "pl-PL",
    }),
    "existing-target-save": Object.freeze({
      profileId: "existing-target-save",
      fusionVersion: "2705.1.25",
      osBuild: "10.0.26200.0",
      locale: "pl-PL",
    }),
    "cancel-move": Object.freeze({
      profileId: "cancel-move",
      fusionVersion: "2705.1.25",
      osBuild: "10.0.26200.0",
      locale: "pl-PL",
      commandIds: ["FusionMoveCommand"],
    }),
    "cancel-offset": Object.freeze({
      profileId: "cancel-offset",
      fusionVersion: "2705.1.25",
      osBuild: "10.0.26200.0",
      locale: "pl-PL",
      commandIds: ["FusionOffsetFacesCommand"],
    }),
  }
);

const sha256 = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const safeHandle = (value: string): number => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0)
    throw new Error("UI window handle cannot be represented exactly");
  return parsed;
};

const parentPathFor = (
  snapshot: UiSnapshot,
  index: number,
  root: number
): string[] => {
  const path: string[] = [];
  let current: number | null = index;
  while (current !== null && current !== root) {
    const control: UiSnapshot["controls"][number] = snapshot.controls[current]!;
    path.unshift(
      `${control.automationId}|${control.controlType}|${control.className}`
    );
    current = control.parent;
  }
  return path.slice(0, 12);
};

const belongsToRoot = (
  snapshot: UiSnapshot,
  index: number,
  root: number
): boolean => {
  let current = index;
  while (true) {
    if (current === root) return true;
    const parent = snapshot.controls[current]?.parent;
    if (parent === null || parent === undefined) return false;
    current = parent;
  }
};

const containerKeyFor = (
  snapshot: UiSnapshot,
  index: number,
  root: number,
  rootKey: string
): string => {
  let current: number | null = index;
  while (current !== null && current !== root) {
    const control: UiSnapshot["controls"][number] = snapshot.controls[current]!;
    if (
      control.controlType === "ControlType.Window" &&
      (control.isModal === true ||
        /QDialog|QMessageBox|QTPLM360LabelDescriptionDialog/i.test(
          control.className
        ) ||
        /MessageBox/i.test(control.automationId))
    )
      return `dialog:${control.runtimeId.join(".")}`;
    current = control.parent;
  }
  return rootKey;
};

export const uiInspectWindows = (snapshot: UiSnapshot): UiInspectWindow[] =>
  snapshot.windows.map((window) => {
    const handle = safeHandle(window.handle);
    const ownerHandle = Number(window.ownerHandle);
    if (!Number.isSafeInteger(ownerHandle) || ownerHandle < 0)
      throw new Error("UI owner handle cannot be represented exactly");
    const rootKey = `root:${window.handle}`;
    const containerRefs = new Map([[rootKey, randomUUID()]]);
    const controls = snapshot.controls.flatMap((row, index) => {
      if (index === window.root || !belongsToRoot(snapshot, index, window.root))
        return [];
      const containerKey = containerKeyFor(
        snapshot,
        index,
        window.root,
        rootKey
      );
      if (!containerRefs.has(containerKey))
        containerRefs.set(containerKey, randomUUID());
      const containerRef = containerRefs.get(containerKey)!;
      const control: Omit<
        UiInspectControl,
        "fingerprint" | "containerRef" | "controlRef"
      > = {
        windowHandle: handle,
        containerKey,
        runtimeId: [...row.runtimeId],
        parentPath: parentPathFor(snapshot, index, window.root),
        automationId: row.automationId,
        name: row.isPassword ? "[redacted]" : row.name,
        controlType: row.controlType.replace(/^ControlType\./, ""),
        className: row.className,
        enabled: row.enabled,
        offscreen: row.offscreen,
        isPassword: row.isPassword,
        invokeAvailable: row.invokeAvailable,
        isModal: row.isModal,
        semanticRole: null,
      };
      return [
        {
          ...control,
          fingerprint: sha256(control),
          containerRef,
          controlRef: randomUUID(),
        },
      ];
    });
    return {
      handle,
      className: window.className,
      title: window.title,
      isMain: window.isMain,
      isModal: window.isModal,
      ownerHandle,
      containerRef: containerRefs.get(rootKey)!,
      containerRefs: [...containerRefs.values()],
      controls,
    };
  });

export const uiInspectProfiles = (
  windows: readonly UiInspectWindow[],
  probe: UiInspectProbeEvidence,
  intent: string | undefined,
  osBuild: string,
  locale: string
): UiInspectProfileCandidate[] => {
  const found: UiInspectProfileCandidate[] = [];
  for (const [profileId, profile] of Object.entries(profiles)) {
    if (intent && profile.intent !== intent) continue;
    if (profile.commandId && probe.activeCommand?.id !== profile.commandId)
      continue;
    for (const window of windows) {
      const grouped = new Map<string, UiInspectControl[]>();
      for (const control of window.controls) {
        if (!grouped.has(control.containerRef))
          grouped.set(control.containerRef, []);
        grouped.get(control.containerRef)!.push(control);
      }
      for (const [containerRef, controls] of grouped) {
        const matches = (automationId: string | undefined, type?: string) =>
          controls.filter(
            (control) =>
              automationId !== undefined &&
              control.automationId === automationId &&
              (type === undefined || control.controlType === type)
          );
        const titleMatches = matches(profile.titleAutomationId, "Text");
        const messageMatches = matches(profile.messageAutomationId, "Text");
        if (
          (profile.titleAutomationId && titleMatches.length !== 1) ||
          (profile.messageAutomationId && messageMatches.length !== 1)
        )
          continue;
        if (
          profile.dialogClass &&
          !window.className.includes(profile.dialogClass) &&
          !controls.some(
            (control) =>
              control.className.includes(profile.dialogClass!) ||
              control.parentPath.some((part) =>
                part.includes(profile.dialogClass!)
              )
          )
        )
          continue;
        const buttons = matches(profile.buttonAutomationId, "Button").filter(
          (control) =>
            control.enabled && !control.offscreen && control.invokeAvailable
        );
        const localized = profile.localized?.[locale.split("-")[0] ?? ""];
        if (
          localized?.title &&
          !titleMatches.some((control) => control.name === localized.title)
        )
          continue;
        if (
          localized?.message &&
          !messageMatches.some((control) =>
            control.name.includes(localized.message!)
          )
        )
          continue;
        if (
          profile.existingTargetOnly &&
          (!probe.identity?.isSaved || !probe.identity.fileId)
        )
          continue;
        if (!localized) continue;
        for (const control of buttons.filter(
          (button) => button.name === localized.button
        )) {
          const qualification = qualifications[profileId];
          const qualified =
            qualification !== undefined &&
            qualification.fusionVersion === probe.fusionVersion &&
            qualification.osBuild === osBuild &&
            qualification.locale === locale &&
            qualification.profileId === profileId;
          found.push({
            profileId,
            intent: profile.intent,
            action: profile.action,
            matchingMethod: "localizedProfile",
            languageIndependent: false,
            actualLocale: locale,
            qualified,
            qualification: qualified ? qualification : null,
            controlRef: control.controlRef,
            controlName: control.name,
            controlType: control.controlType,
            automationId: control.automationId,
            containerRef,
            preservesUnderlyingFailure:
              profile.preservesUnderlyingFailure === true,
            requiredCommandId: profile.commandId ?? null,
            nativeCommandId: null,
          });
        }
      }
    }
  }
  if (
    intent === "cancelUncommittedCommand" &&
    probe.activeCommand?.isNative === true
  ) {
    for (const profileId of ["cancel-move", "cancel-offset"]) {
      const qualification = qualifications[profileId]!;
      if (
        qualification.fusionVersion !== probe.fusionVersion ||
        qualification.osBuild !== osBuild ||
        qualification.locale !== locale ||
        !qualification.commandIds?.includes(probe.activeCommand.id)
      )
        continue;
      found.push({
        profileId,
        intent,
        action: "cancel",
        matchingMethod: "nativeCommand",
        languageIndependent: true,
        actualLocale: locale,
        qualified: true,
        qualification,
        controlRef: null,
        nativeCommandId: probe.activeCommand.id,
        commandIds: qualification.commandIds,
      });
    }
  }
  return found;
};
