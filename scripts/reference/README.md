# Local reference test dependencies

The reference worker requires CPython 3.10–3.12 with Pillow, NumPy and SciPy.
Public operations only probe the selected interpreter; they never install packages.

For repository tests, prepare a private virtual environment and set
`REFERENCE_TEST_PYTHON` to its Python executable before `npm run quality`:

```sh
python3 -m venv /tmp/opencode/reference-test-python
/tmp/opencode/reference-test-python/bin/python -m pip install -r scripts/reference/requirements.txt
REFERENCE_TEST_PYTHON=/tmp/opencode/reference-test-python/bin/python npm run quality
```

The default test interpreter is `python3`; missing dependencies fail explicitly.
This test-only variable does not change public interpreter selection (`python`,
then `FMCAD_PYTHON`, then `python3`). No Fusion, Native owner or queue is needed.
