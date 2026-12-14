"""Materialize exact pinned native binaries without overwriting retained read-only assets."""
import os
import pathlib
import sys
import tarfile
import tempfile

root = pathlib.Path(sys.argv[1])
names = {"firecracker-v1.18.0-x86_64", "jailer-v1.18.0-x86_64"}
contents = {}
with tarfile.open(root / "firecracker-v1.18.0-x86_64.tgz") as archive:
    for member in archive.getmembers():
        name = pathlib.Path(member.name).name
        if member.isfile() and name in names:
            if name in contents:
                raise RuntimeError("Duplicate pinned native asset")
            with archive.extractfile(member) as source:
                data = source.read(16 * 1024 * 1024 + 1)
            if not data or len(data) > 16 * 1024 * 1024:
                raise RuntimeError("Pinned native asset size refused")
            contents[name] = data
if set(contents) != names:
    raise RuntimeError("Missing pinned native asset")
for name, data in contents.items():
    path = root / name
    if path.is_symlink() or (path.exists() and path.read_bytes() != data):
        raise RuntimeError("Existing native asset differs; retained assets cannot be overwritten")
for name, data in contents.items():
    path = root / name
    if path.exists():
        continue
    descriptor, temporary = tempfile.mkstemp(prefix=".native-", dir=root)
    try:
        with os.fdopen(descriptor, "wb") as target:
            target.write(data)
            target.flush()
            os.fchmod(target.fileno(), 0o555)
        try:
            os.link(temporary, path)
        except FileExistsError:
            if path.is_symlink() or path.read_bytes() != data:
                raise RuntimeError("Concurrent native asset differs")
    finally:
        os.unlink(temporary)
