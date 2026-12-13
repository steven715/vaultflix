#!/usr/bin/env bash
# Usage: check-media-mounts.sh <container>...
#
# Fails when a video mount under /mnt/host/ is empty inside a running
# container, printing one "<container>:<mount>" line per empty mount.
#
# Why: when Docker Desktop starts before WSL has mounted the Windows drives,
# the containers bind an empty directory. Everything still reports healthy,
# but every stream 404s. Restarting the container keeps the empty bind; only
# recreating it binds the real directory again (see docs/conventions/docker.md).
set -euo pipefail

if [ "$#" -eq 0 ]; then
	echo "usage: $0 <container>..." >&2
	exit 2
fi

empty=()
for container in "$@"; do
	name=$(docker inspect -f '{{.Name}}' "$container")
	name=${name#/}
	mounts=$(docker inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}{{println .Destination}}{{end}}{{end}}' "$container")
	while IFS= read -r dest; do
		case "$dest" in /mnt/host/*) ;; *) continue ;; esac
		first=$(docker exec "$container" sh -c 'ls -A "$1" 2>/dev/null | head -n 1' _ "$dest")
		if [ -z "$first" ]; then
			empty+=("$name:$dest")
		fi
	done <<<"$mounts"
done

if [ "${#empty[@]}" -gt 0 ]; then
	printf '%s\n' "${empty[@]}"
	exit 1
fi
