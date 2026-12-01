#!/usr/bin/env bash
# scripts/scale_down.sh
# Gracefully decommissions datanode3 before stopping scale profile containers.
set -euo pipefail

TIMEOUT="${1:-90}"
DN3_ID=$(docker compose ps -q datanode3 || true)
if [ -z "$DN3_ID" ]; then
  echo "datanode3 is not running."
  exit 0
fi

DN3_HOST=$(docker inspect --format '{{.Config.Hostname}}' "$DN3_ID")
DN3_IP=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$DN3_ID")

echo "=== Decommissioning datanode3 ($DN3_HOST / $DN3_IP) ==="
docker exec namenode bash -c "printf '%s\n%s\n' '$DN3_HOST' '$DN3_IP' > /etc/hadoop/dfs.exclude"
docker exec namenode hdfs dfsadmin -refreshNodes

elapsed=0
while [ "$elapsed" -lt "$TIMEOUT" ]; do
  if docker exec namenode hdfs dfsadmin -report 2>/dev/null | grep -q "Decommission Status : Decommissioned"; then
    echo "datanode3 reached Decommissioned state."
    break
  fi
  sleep 3
  elapsed=$((elapsed + 3))
done

echo "=== Stopping scale profile containers ==="
docker compose stop datanode3 nodemanager2
docker exec namenode bash -c ": > /etc/hadoop/dfs.exclude"
docker exec namenode hdfs dfsadmin -refreshNodes

echo "=== HDFS Report After Scale-Down ==="
docker exec namenode hdfs dfsadmin -report
