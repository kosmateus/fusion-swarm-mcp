# `measure.contains` E2E kit

**Qualification status: `NOT_QUALIFIED`.** This worktree has no live Fusion grant. No SDK discovery, Fusion call, broker submission, queue activity, host write, or cloud save has been performed.

## Offline evidence

`tests/cad-measure-contains.test.ts` exercises the public MCP `execute_cad` boundary with an offline operation port, executes the generated Native wrapper against a fake SDK, and checks the exact unsaved-document identity receipt. It hashes the prepared caller, Native wrapper, and serialized `execute_python` RPC bytes. The fake SDK is not live Fusion proof.

Run the method tests and strict admission with the worktree-pinned Python environment:

```sh
export FMCAD_PYTHON=/home/kamil/.local/share/fusion-swarm-mcp/python-envs/sheet-bends-py312/bin/python
export FMCAD_REFERENCE_PYTHON="$FMCAD_PYTHON"
export REFERENCE_TEST_PYTHON="$FMCAD_PYTHON"
export PATH="/home/kamil/.local/share/fusion-swarm-mcp/python-envs/sheet-bends-py312/bin:/home/kamil/.nvm/versions/node/v24.15.0/bin:$PATH"
unset TMPDIR
npm run build
npx tsc -p tsconfig.test.json
node --test .test-build/tests/cad-measure-contains.test.js
```

## Offline payload measurements

Measured serially against the pinned definitions on 2026-12-26. “Caller” is the compiled Python string executed by the Native wrapper; “Native” is the complete `preparePinnedPython` executable; “RPC” is the UTF-8 JSON `execute_python` payload. Checker times are one-run observations, not performance guarantees.

| Input variant        | Caller bytes | Native bytes | RPC bytes | Checker ms |
| -------------------- | -----------: | -----------: | --------: | ---------: |
| Cylinder             |       11,023 |       12,884 |    14,179 |      2,709 |
| Ring                 |       11,331 |       13,209 |    14,527 |      2,271 |
| Box                  |        9,687 |       11,492 |    12,708 |      2,397 |
| Sphere               |        9,197 |       10,986 |    12,181 |      2,268 |
| Union of two spheres |        9,449 |       11,290 |    12,588 |      2,133 |
| Native body token    |       23,531 |       25,835 |    27,714 |      2,163 |

For the measured sphere input (`requestId=metric-sphere`, document `Metric target` / `metric-target`), the caller, Native, and RPC SHA-256 values were respectively:

- Caller: `ab353a21f43c623cca60687203b2001646a05d20f0d6cc89cd5732b876dca42d`
- Native: `2d2d9a12a0d224aeeee677f4b9b98257d40af38ae78b181a7388d52a757a5469`
- RPC: `f304f2e4f2825092181d72fe6f4a442d3387ef2e0ade5760e0ce36953c94b8d1`

The pinned legacy runtime module is 17,799 bytes (`a3ffb675c5294909708398b57af455fe26a08aa75dc467195e8d1404d0b8f41c`); the current method source file is 17,906 bytes (`113965156f0dc029ccac7755b77ef2f52ecbd90d2f59988d4e17f7031486c219`). The legacy source-file count is context only, not a byte-for-byte prior Native/RPC measurement: its historical transport did not emit this same wrapper. No wire-size reduction claim is made from those unlike artifacts.

## Live evidence still pending

All fields below remain pending; do not infer them from offline tests or fill them with fixture values:

| Evidence                                                        | State     |
| --------------------------------------------------------------- | --------- |
| Separately authorized live grant and binding                    | `pending` |
| Owned unsaved Fusion document name and creation ID              | `pending` |
| Exact candidate caller/source SHA-256                           | `pending` |
| Final Native Python and `execute_python` RPC capture/SHA-256    | `pending` |
| Live receipt tied to the exact target and caller hash           | `pending` |
| Independent readback of the returned classifications            | `pending` |
| Identity-guarded disposal of the owned unsaved fixture          | `pending` |
| Sequential payload-minimum review 1, then architecture review 2 | `pending` |

After a grant is supplied, use one uniquely owned unsaved design document and record its actual `name` plus `creationId` before execution. Keep the fixture read-only for this method test. Capture the caller, decoded Native wrapper, and exact final RPC code/bytes without credentials. Verify the independent result against the same pinned body and points, and only dispose of the fixture after rechecking both identity fields; never save it as part of this test. Any payload-byte change requires fresh live execution, exact-target readback, and matching caller/Native/RPC hashes.
