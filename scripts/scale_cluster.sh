#!/usr/bin/env bash
# scripts/scale_cluster.sh
# Starts the Compose "scale" profile, waits for 3 live DataNodes, runs balancer.
set -euo pipefail

TARGET_DN="${1:-3}"
TIMEOUT="${2:-90}"

echo "=== Starting scale profile ==="
docker compose --profile scale up -d

elapsed=0
live=0
while [ "$elapsed" -lt "$TIMEOUT" ]; do
  live=$(docker exec namenode hdfs dfsadmin -report 2>/dev/null | grep -oE 'Live datanodes \([0-9]+\)' | grep -oE '[0-9]+' || echo 0)
  if [ "$live" -ge "$TARGET_DN" ]; then
    break
  fi
  sleep 3
  elapsed=$((elapsed + 3))
done

echo "Live DataNodes detected: $live (target=$TARGET_DN)"
if [ "$live" -lt "$TARGET_DN" ]; then
  echo "Timed out waiting for $TARGET_DN live DataNodes" >&2
  exit 1
fi

echo "=== Running HDFS Balancer ==="
docker exec namenode hdfs balancer -threshold 1 || true

echo "=== HDFS Report After Scale-Out ==="
docker exec namenode hdfs dfsadmin -report
