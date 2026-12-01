# scripts/scale_cluster.ps1
# Starts the Compose "scale" profile (datanode3 + nodemanager2), waits until
# hdfs dfsadmin -report sees 3 live DataNodes, runs hdfs balancer, and prints report.

param(
    [int]$TargetDataNodes = 3,
    [int]$TimeoutSeconds = 90
)

$ErrorActionPreference = "Continue"

Write-Host "=== Starting scale profile ==="
docker compose --profile scale up -d
if ($LASTEXITCODE -ne 0) { throw "Failed to start scale profile" }

$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$liveCount = 0
while ((Get-Date) -lt $deadline) {
    $rep = docker exec namenode hdfs dfsadmin -report 2>&1
    $match = ($rep | Select-String -Pattern "Live datanodes \((\d+)\)")
    if ($match -and $match.Matches.Count -gt 0) {
        $liveCount = [int]$match.Matches[0].Groups[1].Value
        if ($liveCount -ge $TargetDataNodes) {
            break
        }
    }
    Start-Sleep -Seconds 3
}

Write-Host "Live DataNodes detected: $liveCount (target=$TargetDataNodes)"
if ($liveCount -lt $TargetDataNodes) {
    throw "Timed out waiting for $TargetDataNodes live DataNodes"
}

Write-Host "=== Running HDFS Balancer ==="
docker exec namenode hdfs balancer -threshold 1

Write-Host "=== HDFS Report After Scale-Out ==="
docker exec namenode hdfs dfsadmin -report
