FROM ubuntu:22.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates curl genisoimage qemu-system-x86 rpcbind

WORKDIR /vm
RUN curl -fsSL --retry 3 https://cloud-images.ubuntu.com/releases/jammy/release-20261213/ubuntu-22.04-server-cloudimg-amd64.img -o ubuntu.img \
    && echo '3b788f8261b332ecda073aae2d3eed458b54a824479c045a4902bc4861932143  ubuntu.img' | sha256sum -c -

# Supply the packages missing from the pinned guest without running apt update under emulation.
RUN mkdir -p seed/packages && cd seed/packages \
    && apt-get download keyutils libnfsidmap1 nfs-common nfs-kernel-server rpcbind
COPY server/user-data server/meta-data seed/
COPY fixtures seed/fixtures
RUN genisoimage -quiet -output seed.iso -volid cidata -joliet -rock seed
COPY server/start.sh server/check.sh ./
CMD ["sh", "start.sh"]
