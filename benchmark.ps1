# benchmark.ps1
# E-Commerce Clickstream MapReduce Scalability Benchmark
# Runs 100K, 1M, and 2M rows x 3 runs each on YARN with combiner.
# Writes benchmark_results.csv in UTF-8 without BOM and LF line endings.

$ErrorActionPreference = "Continue"

$csvFile = "benchmark_results.csv"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("rows,run,file_size_bytes,block_count,elapsed_seconds")

$testSizes = @(100000, 1000000, 2000000)
$runsPerSize = 3

$classpath = "/etc/hadoop:/opt/hadoop-3.2.1/share/hadoop/common/lib/*:/opt/hadoop-3.2.1/share/hadoop/common/*:/opt/hadoop-3.2.1/share/hadoop/hdfs:/opt/hadoop-3.2.1/share/hadoop/hdfs/lib/*:/opt/hadoop-3.2.1/share/hadoop/hdfs/*:/opt/hadoop-3.2.1/share/hadoop/mapreduce/lib/*:/opt/hadoop-3.2.1/share/hadoop/mapreduce/*:/opt/hadoop-3.2.1/share/hadoop/yarn:/opt/hadoop-3.2.1/share/hadoop/yarn/lib/*:/opt/hadoop-3.2.1/share/hadoop/yarn/*"

docker cp mapper.py namenode:/tmp/mapper.py
docker cp reducer.py namenode:/tmp/reducer.py
docker exec namenode chmod +x /tmp/mapper.py /tmp/reducer.py

Write-Host "=================================================="
Write-Host "Starting Scalability Benchmark (100K, 1M, 2M x 3 runs)"
Write-Host "=================================================="

$statsBySize = @{}

foreach ($rows in $testSizes) {
    Write-Host "`n--------------------------------------------------"
    Write-Host "Generating Dataset Size: $rows rows (seed=42)"
    Write-Host "--------------------------------------------------"

    python generate_data.py --rows $rows --seed 42 --output clickstream.csv --manifest clickstream_manifest.json
    $fileSizeBytes = (Get-Item "clickstream.csv").Length
    $fileSizeMB = [math]::Round($fileSizeBytes / 1MB, 2)
    Write-Host "Generated file size: $fileSizeBytes bytes ($fileSizeMB MB)"

    docker cp clickstream.csv namenode:/tmp/clickstream.csv
    docker exec namenode hdfs dfs -mkdir -p /ecommerce/raw
    docker exec namenode hdfs dfs -D dfs.blocksize=16777216 -D dfs.replication=2 -put -f /tmp/clickstream.csv /ecommerce/raw/clickstream.csv

    $fsckLines = docker exec namenode hdfs fsck /ecommerce/raw/clickstream.csv
    $fsckText = $fsckLines -join "`n"
    $blockCount = 1
    if ($fsckText -match 'Total blocks \(validated\):\s+(\d+)') {
        $blockCount = [int]$Matches[1]
    }
    Write-Host "HDFS Block Count: $blockCount blocks (16MB block size, replication=2)"

    $runTimes = @()
    for ($run = 1; $run -le $runsPerSize; $run++) {
        Write-Host ">> [$rows rows] Run $run / $runsPerSize on YARN (with combiner)..."
        docker exec namenode hdfs dfs -rm -r -f /ecommerce/bench_out | Out-Null

    $mrElapsed = Measure-Command {
            $benchLog = docker exec namenode hadoop jar /opt/hadoop-3.2.1/share/hadoop/tools/lib/hadoop-streaming-3.2.1.jar `
                -D mapreduce.framework.name=yarn `
                -D yarn.resourcemanager.hostname=resourcemanager `
                -D yarn.app.mapreduce.am.env=HADOOP_MAPRED_HOME=/opt/hadoop-3.2.1 `
                -D mapreduce.map.env=HADOOP_MAPRED_HOME=/opt/hadoop-3.2.1 `
                -D mapreduce.reduce.env=HADOOP_MAPRED_HOME=/opt/hadoop-3.2.1 `
                -D mapreduce.application.classpath=$classpath `
                -D stream.num.map.output.key.fields=2 `
                -D stream.num.reduce.output.key.fields=2 `
                -D mapreduce.job.reduces=1 `
                -files /tmp/mapper.py,/tmp/reducer.py `
                -mapper "python3 mapper.py" `
                -combiner "python3 reducer.py" `
                -reducer "python3 reducer.py" `
                -input /ecommerce/raw/clickstream.csv `
                -output /ecommerce/bench_out 2>&1
            if ($LASTEXITCODE -ne 0) {
                $benchLog | Select-Object -Last 20
                throw "Benchmark YARN job failed for $rows rows run $run"
            }
        }
        $elapsedSec = [math]::Round($mrElapsed.TotalSeconds, 2)
        $runTimes += $elapsedSec
        $lines.Add("$rows,$run,$fileSizeBytes,$blockCount,$elapsedSec")
        Write-Host "   Run $run completed in $elapsedSec s"
    }

    $mean = [math]::Round(($runTimes | Measure-Object -Average).Average, 2)
    $sumSq = 0.0
    foreach ($t in $runTimes) { $sumSq += [math]::Pow(($t - $mean), 2) }
    $stdev = [math]::Round([math]::Sqrt($sumSq / ($runTimes.Count - 1)), 2)
    $statsBySize[$rows] = @{ Mean = $mean; Stdev = $stdev; SizeMB = $fileSizeMB; Blocks = $blockCount }
}

# Write UTF-8 without BOM and LF endings
$content = ($lines -join "`n") + "`n"
[System.IO.File]::WriteAllText((Join-Path (Get-Location) $csvFile), $content, $utf8NoBom)

Write-Host "`n=================================================="
Write-Host "Benchmark Summary (3 runs per size)"
Write-Host "=================================================="
foreach ($rows in $testSizes) {
    $s = $statsBySize[$rows]
    Write-Host ("{0,8} rows | {1,6} MB | {2,2} blocks | mean={3}s | stdev={4}s" -f $rows, $s.SizeMB, $s.Blocks, $s.Mean, $s.Stdev)
}
