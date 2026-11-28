import pathlib
import sys
import types
import unittest


source_path = pathlib.Path(sys.argv.pop())
module = {}
source = source_path.read_text(encoding="utf-8")
exec(compile(source, str(source_path), "exec"), module)


class Document:
    def __init__(self, name, creation_id, saved, modified, file=None, error=None):
        self.name = name
        self.creationId = creation_id
        self.isSaved = saved
        self.isModified = modified
        self._file = file
        self._error = error
        self.dataFileReads = 0
        self.activateCalls = 0
        self.saveCalls = 0

    @property
    def dataFile(self):
        self.dataFileReads += 1
        if self._error is not None:
            raise self._error
        return self._file

    def activate(self):
        self.activateCalls += 1
        return True

    def save(self):
        self.saveCalls += 1
        return True


class DocumentStatusTests(unittest.TestCase):
    status_handler = staticmethod(module["_document_status"])

    def call_status(self, doc):
        return self.status_handler(doc)

    def test_unsaved_snapshot_skips_data_file_and_preserves_document(self):
        doc = Document(
            "Untitled",
            "unsaved-creation",
            False,
            True,
            error=RuntimeError("3 : Failed to get temporary file"),
        )
        before = (doc.name, doc.creationId, doc.isSaved, doc.isModified)

        result = self.call_status(doc)

        self.assertEqual(
            result,
            {
                "name": "Untitled",
                "creationId": "unsaved-creation",
                "saved": False,
                "modified": True,
                "fileId": None,
                "fileName": None,
                "version": None,
                "versionId": None,
                "isComplete": None,
                "isReadOnly": None,
                "folderId": None,
                "projectId": None,
            },
        )
        self.assertEqual(doc.dataFileReads, 0)
        self.assertEqual(
            (doc.name, doc.creationId, doc.isSaved, doc.isModified), before
        )
        self.assertEqual((doc.activateCalls, doc.saveCalls), (0, 0))

    def test_saved_snapshot_reports_exact_data_file_identity_without_side_effects(self):
        project = types.SimpleNamespace(id="project-42")
        folder = types.SimpleNamespace(id="folder-17", parentProject=project)
        file = types.SimpleNamespace(
            id="datafile-9",
            name="Assembly",
            versionNumber=7,
            versionId="datafile-9?version=7",
            isComplete=True,
            isReadOnly=False,
            parentFolder=folder,
        )
        doc = Document("Assembly", "saved-creation", True, False, file=file)
        before = (doc.name, doc.creationId, doc.isSaved, doc.isModified, doc._file)

        result = self.call_status(doc)

        self.assertEqual(
            result,
            {
                "name": "Assembly",
                "creationId": "saved-creation",
                "saved": True,
                "modified": False,
                "fileId": "datafile-9",
                "fileName": "Assembly",
                "version": 7,
                "versionId": "datafile-9?version=7",
                "isComplete": True,
                "isReadOnly": False,
                "folderId": "folder-17",
                "projectId": "project-42",
            },
        )
        self.assertEqual(doc.dataFileReads, 1)
        self.assertEqual(
            (doc.name, doc.creationId, doc.isSaved, doc.isModified, doc._file),
            before,
        )
        self.assertEqual((doc.activateCalls, doc.saveCalls), (0, 0))

    def test_only_known_temporary_file_error_is_reported(self):
        known_error = RuntimeError("3 : Failed to get temporary file")
        doc = Document("Cloud file", "cloud-creation", True, False, error=known_error)

        result = self.call_status(doc)

        self.assertEqual(
            result["dataFileError"],
            {
                "type": "RuntimeError",
                "message": "3 : Failed to get temporary file",
            },
        )
        unexpected_error = RuntimeError("access denied")
        doc._error = unexpected_error
        with self.assertRaises(RuntimeError) as caught:
            self.call_status(doc)
        self.assertIs(caught.exception, unexpected_error)

    def test_missing_optional_file_metadata_is_reported_as_none(self):
        file = types.SimpleNamespace(id="file-id", name="Saved", parentFolder=None)
        doc = Document("Saved", "saved-creation", True, False, file=file)

        result = self.call_status(doc)

        self.assertEqual(
            result,
            {
                "name": "Saved",
                "creationId": "saved-creation",
                "saved": True,
                "modified": False,
                "fileId": "file-id",
                "fileName": "Saved",
                "version": None,
                "versionId": None,
                "isComplete": None,
                "isReadOnly": None,
                "folderId": None,
                "projectId": None,
            },
        )

if __name__ == "__main__":
    unittest.main()
