"""Restore guest UID/GID metadata from the pinned image without host chown."""
import pathlib
import sys
import tarfile

root = pathlib.Path(sys.argv[1])
lines = ["set_inode_field / uid 0", "set_inode_field / gid 0"]
with tarfile.open(root / "source.tar") as archive:
    for member in archive.getmembers():
        relative = member.name.removeprefix("./")
        if relative.startswith("/") or ".." in pathlib.PurePosixPath(relative).parts:
            raise RuntimeError("Unexpected guest archive path")
        name = "/" + relative
        # debugfs preserves literal backslashes inside quotes; quotes and line breaks cannot be represented safely.
        if any(char in name for char in ('"', '\n', '\r', '\0')):
            raise RuntimeError("Unexpected guest filename")
        lines.extend([
            f'set_inode_field "{name}" uid {member.uid}',
            f'set_inode_field "{name}" gid {member.gid}',
        ])
for name in ["/init", "/runtime", "/runtime/worker.mjs", "/runtime/vsock-relay", "/workspace"]:
    lines.extend([f'set_inode_field "{name}" uid 0', f'set_inode_field "{name}" gid 0'])
(root / "ownership.debugfs").write_text("\n".join(lines) + "\n")
