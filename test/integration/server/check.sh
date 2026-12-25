#!/bin/sh
set -eu

# Use RPC universal addresses so the minimal image doesn't need /etc/services.
check() {
  rpcinfo -T tcp -a "127.0.0.1.$(($1 / 256)).$(($1 % 256))" "$2" "$3"
}

check 10111 100000 2
check 20048 100005 1
check 20048 100005 3
check 12049 100003 2
check 12049 100003 3
