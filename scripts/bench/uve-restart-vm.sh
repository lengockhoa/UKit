#!/usr/bin/env bash
# uve-restart.mjs in a virtual machine with its own kernel and disk: an orderly restart, then a hard reset in the middle of a run.
#   bash scripts/bench/uve-restart-vm.sh <checkout with node_modules> <new work dir> <record.json> [cases]
# Linux x64 with /dev/kvm, qemu-system-x86, qemu-utils and cloud-image-utils. Meant for a hosted runner that is thrown away afterwards.
set -euo pipefail
repo=$(realpath "$1"); mkdir "$2"; work=$(realpath "$2"); out=$(realpath -m "$3"); cases=${4:-2000}
image=https://cloud-images.ubuntu.com/noble/current
cd "$work"
curl -fsSL --retry 3 -o SHA256SUMS "$image/SHA256SUMS"
curl -fsSL --retry 3 -o noble-server-cloudimg-amd64.img "$image/noble-server-cloudimg-amd64.img"
grep ' \*noble-server-cloudimg-amd64.img$' SHA256SUMS | sha256sum -c -
qemu-img create -q -f qcow2 -F qcow2 -b noble-server-cloudimg-amd64.img disk.qcow2 30G
ssh-keygen -q -t ed25519 -N '' -f key
cat > user-data <<USER
#cloud-config
users:
  - name: bench
    shell: /bin/bash
    sudo: ALL=(ALL) NOPASSWD:ALL
    ssh_authorized_keys: ["$(cat key.pub)"]
USER
echo 'instance-id: bench' > meta-data
cloud-localds seed.img user-data meta-data
qemu-system-x86_64 -enable-kvm -cpu host -smp "$(nproc)" -m 10240 -display none -daemonize -pidfile qemu.pid \
  -drive file=disk.qcow2,if=virtio -drive file=seed.img,if=virtio,format=raw \
  -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22 -serial file:serial.log -qmp unix:qmp.sock,server,nowait
trap 'kill "$(cat "$work/qemu.pid")" 2>/dev/null || true' EXIT

# A connection to a machine that went away ends by itself after 20 seconds; no command waits longer than LIMIT.
vm() { timeout "${LIMIT:-900}" ssh -i "$work/key" -p 2222 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=5 -o ServerAliveCountMax=4 bench@127.0.0.1 "$@"; }
# Waits until the machine answers with a boot id other than the one given.
wait_boot() {
  for _ in $(seq 1 120); do
    id=$(LIMIT=20 vm cat /proc/sys/kernel/random/boot_id 2>/dev/null || true)
    if [ -n "$id" ] && [ "$id" != "$1" ]; then echo "$id"; return 0; fi
    sleep 3
  done
  tail -40 "$work/serial.log" >&2; return 1
}
phase() { echo "phase $1 $(date -u +%T)"; LIMIT=1800 vm "cd ~/repo && PATH=\$HOME/node/bin:\$PATH node scripts/bench/uve-restart.mjs --root \$HOME/project --out \$HOME/record.json --phase $1 --cases $cases" || { tail -40 "$work/serial.log" >&2; return 1; }; vm cat record.json > "$out"; }

boot=$(wait_boot none); echo "first boot $boot"
vm 'cloud-init status --wait >/dev/null || true; git --version; mkdir -p repo node; git config --global user.email bench@example.invalid; git config --global user.name bench'
tar -C "$(dirname "$(dirname "$(command -v node)")")" -cf - bin/node | vm 'tar -C node -xf -'
tar -C "$repo" -cf - . | vm 'tar -C repo -xf -'
phase prepare
phase killed
LIMIT=60 vm 'sudo systemctl reboot' || true
boot=$(wait_boot "$boot"); echo "after an orderly restart $boot"
phase restarted
phase leave
printf '%s\n%s\n' '{"execute":"qmp_capabilities"}' '{"execute":"system_reset"}' | python3 -c '
import socket, sys
s = socket.socket(socket.AF_UNIX); s.connect("qmp.sock"); f = s.makefile("rw"); f.readline()
for line in sys.stdin:
    f.write(line); f.flush(); print(f.readline().strip())'
boot=$(wait_boot "$boot"); echo "after a hard reset $boot"
phase restarted
