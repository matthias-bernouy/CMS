#!/bin/sh
set -eu
mount -t proc proc /proc
mount -t sysfs sys /sys
/runtime/browser-proxy --loopback
if ! mountpoint -q /dev; then mount -t devtmpfs dev /dev; fi
mount -t tmpfs -o size=128m,nosuid,nodev,mode=1777 tmp /tmp
mkdir -p /dev/shm
mount -t tmpfs -o size=128m,nosuid,nodev,mode=1777 shm /dev/shm
mount -o nosuid,nodev /dev/vdb /workspace
if [ -d /workspace/lost+found ]; then rmdir /workspace/lost+found; fi
chown 1000:1000 /workspace
stty -F /dev/ttyS0 raw -echo
cd /workspace
/usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all /runtime/browser-proxy &
echo ULVIA_WORKER_STARTING
exec /usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all /usr/bin/prlimit --nproc=256:256 --nofile=1024:1024 -- /runtime/vsock-relay /usr/local/bin/bun /runtime/worker.mjs
