#!/bin/sh
set -eu
exec qemu-system-x86_64 -accel kvm -accel tcg -cpu max -smp 2 -m 1024 -display none -serial stdio -no-reboot \
  -drive file=ubuntu.img,format=qcow2,if=virtio,snapshot=on \
  -drive file=seed.iso,format=raw,media=cdrom,readonly=on \
  -nic user,model=virtio-net-pci,hostfwd=tcp::10111-:111,hostfwd=tcp::12049-:2049,hostfwd=tcp::20048-:20048
