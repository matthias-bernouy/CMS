#!/bin/sh
set -eu
mount -t proc proc /proc
mount -t sysfs sys /sys
mount -t devtmpfs dev /dev
mount -t tmpfs -o size=16m,nosuid,nodev,noexec tmp /tmp
mount -o nosuid,nodev /dev/vdb /workspace
if [ -d /workspace/lost+found ]; then rmdir /workspace/lost+found; fi
chown 1000:1000 /workspace
stty -F /dev/ttyS0 raw -echo
echo ULVIA_WORKER_STARTING
cd /workspace
exec /usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all /usr/bin/prlimit --nproc=32:32 --nofile=64:64 -- /runtime/vsock-relay /usr/local/bin/bun /runtime/worker.mjs
