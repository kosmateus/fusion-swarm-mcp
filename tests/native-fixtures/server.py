"""Isolated Native protocol fixture. Never contacts Fusion."""
import base64
import contextlib
import hashlib
import http.server
import io
import json
import pathlib
import sys
import types

config_file = pathlib.Path(sys.argv[1])
turns = {}


class DataFile:
    def __init__(self, file_id, version=1, project_id="project-1", name=None):
        self.id = file_id
        self.versionNumber = version
        self.versionId = f"version-{version}"
        self.name = name or file_id
        self.isComplete = True
        self.isValid = True
        self.parentFolder = types.SimpleNamespace(
            id="folder-1",
            parentProject=types.SimpleNamespace(id=project_id),
        )
        self.versions = DataFiles([])
        self.parentReferences = DataFiles([])
        self.childReferences = DataFiles([])
        self.latestVersion = self


class DataFiles:
    def __init__(self, values):
        self.values = values
        self.count = len(values)

    def item(self, index):
        return self.values[index]


class Data:
    def findFileById(self, file_id):
        if file_id != "file-1":
            return None
        return DataFile(file_id, name="Cloud fixture")


class Document:
    def __init__(self, name):
        self.name = name
        self.creationId = name
        self.dataFile = DataFile("file-" + name)
        self.isSaved = True
        self.isValid = True

    def activate(self):
        app.activeDocument = self
        return True


class Documents:
    items = [Document("target-a"), Document("target-b")]
    count = len(items)

    def item(self, index):
        return self.items[index]


class Application:
    @staticmethod
    def get():
        return app


app = types.SimpleNamespace(
    documents=Documents(),
    activeDocument=None,
    data=Data(),
)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = Application
adsk.core.DataFile = DataFile
adsk.core.DataFiles = DataFiles
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = adsk.core


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def respond(self, value, status=200):
        raw = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Mcp-Session-Id", "fixture")
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        config_bytes = config_file.read_bytes()
        config = json.loads(config_bytes)
        if self.headers.get("X-Fmcad-Physical-Grant") != config["token"]:
            self.respond({}, 403)
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/physical/v1/turn-status":
            binding = turns.get(body["turnId"])
            if binding != body:
                self.respond({"state": "unknown", "binding": body})
                return
            evidence = hashlib.sha256(json.dumps(
                {"binding": body, "releasedBy": "dispatch-finally", "state": "released"},
                sort_keys=True, separators=(",", ":"), ensure_ascii=True,
            ).encode()).hexdigest()
            self.respond({
                "state": "released", "binding": body, "evidenceDigest": evidence,
                "physicalEvidenceReference": "fmcad-physical-turn:sha256:" + evidence,
            })
            return
        method = body["method"]
        if method == "initialize":
            self.respond({"jsonrpc": "2.0", "id": body["id"], "result": {
                "protocolVersion": "2025-03-26", "capabilities": {}, "serverInfo": {},
            }})
            return
        if method == "notifications/initialized":
            self.respond({}, 202)
            return
        assert method == "tools/call"
        assert body["params"]["name"] == "execute_python"
        turn_id = self.headers["X-Fmcad-Physical-Turn"]
        target_raw = self.headers["X-Fmcad-Physical-Target"]
        target = base64.urlsafe_b64decode(target_raw + "=" * (-len(target_raw) % 4)).decode()
        binding = {
            "version": 1, "grantDigest": hashlib.sha256(config_bytes).hexdigest(),
            "generation": config["generation"], "physicalRuntime": config["physicalRuntime"],
            "turnId": turn_id, "target": target,
        }
        assert turn_id not in turns, "Fixture rejects duplicate SDK dispatch"
        output, errors = io.StringIO(), io.StringIO()
        scope = {"__name__": "__main__"}
        try:
            with contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
                exec(compile(body["params"]["arguments"]["code"], "<fixture>", "exec"), scope)
            payload = {
                "success": True, "stdout": output.getvalue(), "stderr": errors.getvalue(),
                "return_value": str(scope.get("_mcp_result")), "session_variables": [],
            }
        except Exception as error:
            payload = {
                "success": False, "stdout": output.getvalue(), "stderr": errors.getvalue(),
                "error": str(error), "traceback": "fixture",
            }
        turns[turn_id] = binding
        self.respond({"jsonrpc": "2.0", "id": body["id"], "result": {
            "content": [{"type": "text", "text": json.dumps(payload)}],
            "isError": not payload["success"],
        }})


server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
print(server.server_address[1], flush=True)
server.serve_forever()
