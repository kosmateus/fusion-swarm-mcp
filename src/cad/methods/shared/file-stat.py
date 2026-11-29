import errno
from os import stat_result
from pathlib import Path
from stat import S_ISREG


def _cad_regular_file_stat(path: Path) -> stat_result | None:
    try:
        snapshot = path.stat()
    except OSError as error:
        if error.errno in (errno.ENOENT, errno.ENOTDIR, errno.EBADF, errno.ELOOP) or getattr(
            error, "winerror", None
        ) in (21, 123, 1921):
            return None
        raise
    except ValueError:
        return None
    return snapshot if S_ISREG(snapshot.st_mode) else None


def _cad_readonly_input_stat(path: Path) -> stat_result:
    snapshot = _cad_regular_file_stat(path)
    if snapshot is None:
        raise ValueError(
            "Input file does not exist on the machine running Fusion: " + str(path)
        )
    return snapshot
