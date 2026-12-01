# scripts/scale_down.ps1
# Gracefully decommissions datanode3 before stopping scale profile containers.

param(
    [int]$TimeoutSeconds = 90
)

$ErrorActionPreference = "Continue"

$dn3Id = (docker compose ps -q datanode3).Trim()
if (-not $dn3Id) {
    Write-Host "datanode3 is not running."
    exit 0
}

$dn3Hostname = (docker inspect --format "{{.Config.Hostname}}" $dn3Id).Trim()
$dn3Ip = (docker inspect --format "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}" $dn3Id).Trim()

Write-Host "=== Decommissioning datanode3 ($dn3Hostname / $dn3Ip) ==="
docker exec namenode bash -c "printf '$dn3Hostname\n$dn3Ip\n' > /etc/hadoop/dfs.exclude"
docker exec namenode hdfs dfsadmin -refreshNodes

$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
while ((Get-Date) -lt $deadline) {
    $rep = docker exec namenode hdfs dfsadmin -report 2>&1
    if (($rep -join "`n") -match "Decommission Status : Decommissioned") {
        Write-Host "datanode3 reached Decommissioned state."
        break
    }
    Start-Sleep -Seconds 3
}

Write-Host "=== Stopping scale profile containers ==="
docker compose stop datanode3 nodemanager2
docker exec namenode bash -c ": > /etc/hadoop/dfs.exclude"
docker exec namenode hdfs dfsadmin -refreshNodes

Write-Host "=== HDFS Report After Scale-Down ==="
docker exec namenode hdfs dfsadmin -report
