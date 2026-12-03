# Native drawing handoff

`drawing.package` does not author or modify a native Fusion drawing. Its
`nativeDrawing` field is therefore marked `blocked`; the package report and
scene are references for manual authoring, not a native drawing or proof of
native acceptance.

To complete the handoff:

1. Open the intended source design in Fusion and manually compare its identity
   with `report.json.documentIdentity`. Those name/revision values are supplied
   by the caller; this local operation does not bind them to a Fusion document.
2. Create or update the native drawing through the Fusion UI.
3. Compare the native drawing with the package report's dimensions, item list,
   balloons, checks, and source map. Resolve failed checks and review every
   non-confirmed source before release.
4. Use `scene.json` only as a visual reference. It is not a native or
   associative Fusion drawing; the report's scene hash identifies its exact
   contents.
5. Save and review the native drawing separately in Fusion. Do not treat the
   package report's status as native drawing acceptance.
