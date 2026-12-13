#!/bin/sh
set -eu
mount -t proc proc /proc
mount -t sysfs sys /sys
if ! mountpoint -q /dev; then mount -t devtmpfs dev /dev; fi
mount -o nosuid,nodev /dev/vdb /workspace
mkdir -p /workspace/.system/upper /workspace/.system/work
mount -t overlay overlay -o lowerdir=/,upperdir=/workspace/.system/upper,workdir=/workspace/.system/work /newroot
pivot_root /newroot /newroot/.oldroot
cd /
for directory in proc sys dev workspace; do mount --move "/.oldroot/$directory" "/$directory"; done
umount -l /.oldroot
mount -t tmpfs -o size=256m,mode=1777,nosuid,nodev tmp /tmp
mkdir -p /dev/shm
mount -t tmpfs -o size=256m,mode=1777,nosuid,nodev shm /dev/shm
if [ -d /workspace/lost+found ]; then rmdir /workspace/lost+found; fi
chown 1000:1000 /workspace
/runtime/public-proxy --loopback
stty -F /dev/ttyS0 raw -echo
cd /workspace
export HOME=/workspace
export TMPDIR=/tmp
export ULVIA_WORKSTATION=1
export HTTPS_PROXY=http://127.0.0.1:3128
export HTTP_PROXY=$HTTPS_PROXY
export https_proxy=$HTTPS_PROXY
export http_proxy=$HTTPS_PROXY
export NO_PROXY=localhost,127.0.0.1,::1
export no_proxy=$NO_PROXY
export PLAYWRIGHT_BROWSERS_PATH=/workspace/.cache/ms-playwright
export npm_config_prefix=/workspace/.local
export PIP_DISABLE_PIP_VERSION_CHECK=1
export VIRTUAL_ENV=/workspace/.venv
export PATH=/workspace/.venv/bin:/workspace/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
/usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all /runtime/public-proxy &
# Guest sudo changes only this VM's persistent overlay; host isolation remains outside it.
/usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups /bin/sh -eu -c '
if [ ! -x /workspace/.venv/bin/python ]; then /usr/bin/python3 -m venv /workspace/.venv; fi
mkdir -p "$PLAYWRIGHT_BROWSERS_PATH"
for browser in /ms-playwright/*; do
    destination="$PLAYWRIGHT_BROWSERS_PATH/$(basename "$browser")"
    if [ ! -e "$destination" ]; then ln -s "$browser" "$destination"; fi
done
'
echo ULVIA_WORKER_STARTING
exec /usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups /usr/bin/prlimit --nproc=512:512 --nofile=2048:2048 -- /runtime/vsock-relay /usr/local/bin/bun /runtime/worker.mjs
