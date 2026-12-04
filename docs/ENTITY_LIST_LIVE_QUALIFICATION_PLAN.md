# `entity.list` live qualification plan

This is a plan only. No Fusion SDK, broker queue, Native/RPC execution, or
document creation was performed for this checkpoint.

## Gate before any live call

Do not execute the current private profile planner live. It is not a packaged
`cadMethod`, and it only prepares exact root inputs `{kind: "body"}` and
`{kind: "component"}`. The public contract also includes other kinds and
component/occurrence scopes. Live qualification starts only after the complete
public method and its exact per-input plans are ready, the new broker path is
available, and the coordinating agent assigns a pinned target document.

Before calling Fusion, pin and record the exact `document.name` and
`document.creationId`; confirm `activateDocument` is false and that the request
is the catalog operation `entity.list`, not a test operation or a direct SDK
shortcut. Do not create or modify a model for this read-only operation.

## Read-only execution and evidence

1. Prepare the final candidate through the normal public MCP/CLI path. Save the
   exact input, selected source IDs, caller payload, Native/RPC payload, source
   SHA-256, and the hash of each final UTF-8 payload. Confirm the document pin
   and operation identity at each boundary.
2. Execute only the candidate matching the agreed profile on the pinned
   document. Capture the broker receipt and the actual `entity.list` result;
   a successful receipt alone is not evidence that CAD ran or returned the
   expected entities.
3. Independently read the same pinned document through a separate read-only
   path. Compare entity kinds, references, collection order, and qualified
   description fields with the operation result. Confirm the readback target
   still has the recorded name and creation ID.
4. If the observed collection, reference, or field shape differs from the
   accepted profile, stop qualification before sending a broader payload.
   Record the observation and add a precise profile/guard; do not silently
   fall back to the full context or another entity family.
5. Confirm the document remains unchanged. Since this operation is read-only,
   no model cleanup should be necessary. If a separate owned fixture was
   explicitly created for qualification, verify its exact identity and clean
   up only that fixture.

## Qualification result

Record the exact integrated source commit, input, pinned target, public route,
receipt, independent readback, Caller/Native/RPC payload hashes, and any
fixture cleanup in Beads. A live result does not qualify the method by itself:
offline oracle and strict admission, payload-minimum review, required
independent reviews, CI, integration, and final exact-candidate evidence must
also pass before closing the task.
