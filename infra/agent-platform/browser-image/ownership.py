"""Restore safe pinned-image owners; never interpret an archive filename as debugfs syntax."""
import os,pathlib,sys,tarfile
root=pathlib.Path(sys.argv[1]);lines=['set_inode_field / uid 0','set_inode_field / gid 0']
with tarfile.open(root/'source.tar') as archive:
    for member in archive:
        name=member.name.removeprefix('./')
        if name.startswith('/') or '..' in pathlib.PurePosixPath(name).parts:
            raise RuntimeError('Invalid archive path')
        if not os.path.lexists(root/'tree'/name):
            continue
        if any(c in name for c in ('\\','"','\n','\r','\t')):
            continue
        lines += [f'set_inode_field "/{name}" uid {member.uid}',f'set_inode_field "/{name}" gid {member.gid}']
for name in ['/init','/runtime','/runtime/worker.mjs','/runtime/browser.mjs','/runtime/browser-proxy','/runtime/vsock-relay','/workspace']:
    lines += [f'set_inode_field "{name}" uid 0',f'set_inode_field "{name}" gid 0']
(root/'ownership.debugfs').write_text('\n'.join(lines)+'\n')
