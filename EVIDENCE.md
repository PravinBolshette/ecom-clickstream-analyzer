# 📋 Project Viva Evidence Document: E-Commerce Clickstream Analyzer

This document tracks verified execution evidence, command outputs, and Cloud Computing concepts from **one canonical dataset** (`seed=42`, `2,000,000` rows, `sha256: 8d16269131890b20c25d0010d0dee170e1b50dd5902af64197d0dfbe1d73a970`).

## 🎓 VIT Cloud Computing Syllabus Mapping (Units I–VI)

| Syllabus Unit | Cloud Computing Concept | File / Service in Repo | Verified Real Evidence |
|---|---|---|---|
| **Unit I** — Cloud Models & Fundamentals | IaaS / PaaS / SaaS, Cluster vs. Distributed Computing, Private & Hybrid Cloud | `docker-compose.yml`, `database/schema.sql`, `scripts/load_to_postgres.py`, `PipelineTab.jsx`, `/api/pipeline`, `/api/history` | HDFS (`namenode` + `datanode1..3`) = Private IaaS; `postgres` (`172.28.2.30:5432`) / external PaaS DBaaS (`?sslmode=require`) = PaaS; React UI (`:4000`) = SaaS; `load_to_postgres.py` idempotent `172,893` metrics parity. |
| **Unit II** — Virtualization & Elasticity | Container cgroup Resource Isolation, VM vs. Container, Elastic Scaling (`scale` profile), Graceful Decommission | `docker-compose.yml` (`deploy.resources`, `profiles: ["scale"]`), `scripts/scale_cluster.*`, `scripts/scale_down.*`, `benchmark_results.csv` | `docker inspect` cgroups (`512M` DN, `5G` NM); `3` runs each (`2DN+1NM`: `93.37s`, `3DN+1NM`: `97.14s` `0.96x`, `3DN+2NM`: `55.59s` `1.68x` `84.0%` eff.); `hdfs balancer` + live DN scaling `2 -> 3`. |
| **Unit III** — Cloud Storage & Parallel Processing | HDFS Block Replication, Fault Tolerance, YARN Data Locality, Combiner, 2-Job Session & Co-purchase Chain | `mapper.py`, `reducer.py`, `session_*.py`, `copurchase_mapper.py`, `parity_check.py` | `11` x `16MB` blocks (`repl=2`), `100%` data availability on `datanode2` failure; Phase 7 YARN `application_1796143913744_0003` (`11` rack-local maps, `7,126` combined -> `1,025` keys); pandas parity `DIFFS = 0`. |
| **Unit IV** — Cloud Analytics & Business Value | Clickstream Funnel, Bot Exclusion, Zipf/Pareto ABC, Product Quadrants, Co-purchase Lift, RFM, SMA Forecast | `analytics/insights.py`, `clickstream-ui/server/insights.js`, `app.py`, React BI tabs | `268,132` valid sessions (`8,436` bots excluded), `28.95%` session conv, `52.75%` cart abandonment, `18` Class A products (`81.4%` rev), top bundle `P1003+P1019` (`Lift 4.18`). |
| **Unit V** — Governance, IAM & Cloud Economics | Dual-Role JWT & Server-Side RBAC (`admin` / `analyst`), Rolling-Window SLA Monitor, Multi-Cloud Cost Simulation, Shared Responsibility | `auth.js`, `sla_cost.js`, `config/sla.json`, `config/pricing.json`, `ClusterTab.jsx`, `/api/sla`, `/api/cost-estimate` | `401` unauthenticated, `403` analyst on admin endpoints; SLA `Met` (`33` requests, `100%` avail, `p95=13.46 ms`, batch `49.99 s`); 3-VM cost sim: `$0.0052/run` GCP, `$0.0065/run` Azure/AWS vs `$0` local. |
| **Unit VI** — Cloud Security & VPC Networking | Dual-CIDR VPC (`public-tier` vs. `internal: true` `private-data-tier`), Static IPs, Bastion Gateway, Debug Localhost Profile | `docker-compose.yml`, `docker-compose.debug.yml`, `Dockerfile.dashboard` | `docker network inspect` dual CIDRs (`172.28.1.0/24`, `172.28.2.0/24`); host ports `9000/9870/8088/5432` unreachable; public-only container blocked (`TimeoutError`) reaching DataNode `172.28.2.11:9864`. |

## ⚠️ Honest System Limitations
1. **Single NameNode SPOF:** HDFS runs a single NameNode without ZooKeeper/JournalNode Active-Standby High Availability; losing `namenode` halts cluster metadata resolution until restarted.
2. **Shared Single-Host Hardware:** All Docker containers (`namenode`, `datanode1..3`, `nodemanager1..2`, `postgres`, `dashboard-api`) share one physical Windows/WSL2 host (`16` logical CPUs, `7.459 GiB` Docker RAM), so scaling workers hits Amdahl's Law and CPU/RAM contention above host capacity.
3. **Synthetic Workload:** Clickstream data (`2,000,000` rows, `seed=42`) is deterministically generated rather than ingested from live production web/mobile event streams (e.g., Kafka/Kinesis).
4. **Short Observed SLA Window:** Availability (`100%`) and latency (`p50/p95/p99`) in `/api/sla` are measured only over the current in-memory rolling window (`<= 3600 s`, `min_sample_requests = 20`) since container start, not multi-month uptime.
5. **Simulated Cloud Costs:** `/api/cost-estimate` outputs a **cost simulation** extrapolated from public on-demand VM/disk prices checked `2026-12-01` (`$0.067–$0.0832/hr`) and local single-host runtimes, excluding cloud egress, NAT gateway, or spot discounts; GCP/Azure block-disk rates carry `"ASSUMED - verify"`.
6. **Optional External Managed DB:** Default deployment runs private containerized `postgres` (`172.28.2.30`); true multi-region hybrid persistence requires supplying a managed PaaS DBaaS `DATABASE_URL` (`?sslmode=require`, e.g., Neon/Supabase) in untracked `.env`.

---

## 🔄 What Changed and Why
Earlier baseline runs suffered from synthetic data flaws and incomplete cluster configuration:
1. **Unrealistic Uniformity Fixed:** The old generator produced a flat `1.037` hourly max/min ratio, nearly identical ~16K views per product, only `19,000` sessions (median 105 events/session), `VIEW > SEARCH` (non-monotonic funnel), `42.7%` of purchases for products never viewed in the same session, and ~29.6h span instead of a documented window. The new `generate_data.py` fixes all of these over a deterministic 7-day UTC window (`2026-11-23` to `2026-11-29`) driven by an IST diurnal curve, Zipf product popularity, strict per-session product-level ordering, and ~3% bot sessions.
2. **MapReduce Combiner & Counters Fixed:** Root `mapper.py`/`reducer.py` previously used a silent `hour = "00"` fallback and bare `except:`, and ran without `-combiner`. They now report Hadoop Streaming counters, aggregate float revenues safely as both combiner and reducer (using `-D stream.num.map.output.key.fields=2` and `-D stream.num.reduce.output.key.fields=2`), and pair with a 2-job session chain + co-purchase job.
3. **Single Source of Truth & Multi-Run Benchmarks:** All stale figures from earlier runs were replaced with outputs from this single 2M-row dataset and 3-run benchmarks per scale (`100K`, `1M`, `2M`).

---

## 🧹 Phase 0: Cleanup & Baseline Verification
- Removed `Cloud_Computing_CP.zip`, `*.bak` backups, `__pycache__/`, and `.pytest_cache/` (`Remaining artifacts: 0`).
- Updated `.gitignore` to ignore `clickstream*.csv`, `part-*`, `*.zip`, `*.bak`, `__pycache__/`, `*.py[cod]`, `*.pyo`, `.pytest_cache/`, and `.env`.
- **Baseline `docker compose ps` (after Docker Desktop started):**
  - All 5 containers healthy: `namenode` (`9000`, `9870`), `datanode1` (`9864`), `datanode2` (`9864`), `resourcemanager` (`8088`), `nodemanager` (`8042`).
- **Baseline `python -B -m pytest -q -p no:cacheprovider` (post-cleanup):**
  - `59 passed in 2.01s` (note: an earlier run failed `1/59` on `TestRandomIp.test_octets_in_range` in the now-archived legacy generator).

---

## 🧬 Phase 1: Reproducible Realistic Data Generator (`generate_data.py`)
- **Command:** `python generate_data.py --rows 2000000 --seed 42`
- **Dataset Identity (`clickstream_manifest.json`):**
  - `output_file`: `clickstream.csv`
  - `rows`: `2,000,000` (`172,894,881` bytes / `164.89 MB`)
  - `seed`: `42`
  - `sha256`: `8d16269131890b20c25d0010d0dee170e1b50dd5902af64197d0dfbe1d73a970`
  - `date_range`: `2026-11-23T00:00:00Z` to `2026-11-29T23:35:37Z` (`7` days)
  - `sessions`: `268,132` normal + `8,436` bot (`276,568` total)
- **Tests (`python -B -m pytest tests/test_generator.py -v -p no:cacheprovider`):** `10 passed in 0.84s`.

---

## ⚙️ Phase 2: Extended Hadoop MapReduce Pipeline, Combiner & Parity
- Moved unused legacy `src/`, `config/`, `database/`, `scripts/`, and legacy `tests/test_analytics.py` to `archive/`, with `pytest.ini` scoping `pytest` to `tests/`.
- Added `session_mapper.py`, `session_reducer.py`, `session_agg_mapper.py`, `session_agg_reducer.py`, `copurchase_mapper.py`, and `parity_check.py`.
- **Tests (`python -B -m pytest -v -p no:cacheprovider`):** `27 passed in 6.45s` (LF line endings, Python 3.5.3 AST checks, Hadoop counter checks, combiner equivalence, and full MapReduce vs. pandas groupby parity).
- **Container `python3 -m py_compile` (Python 3.5.3 inside `namenode`):** Exit code `0` across all 7 cluster scripts.
- **10,000-Row Parity Check:**
  `PARITY: {'job1_keys': 835, 'job2_keys': 973, 'job3_keys': 277, 'map_output_lines': 80650, 'combined_output_lines': 835}`

---

## 🚀 Phase 3: Cluster Execution, Fault Tolerance & 3-Run Benchmarks

### 1. HDFS Ingestion & Block Health (`hdfs fsck`)
- **Target:** `/ecommerce/raw/clickstream.csv` (`172,894,881` bytes, `sha256: 8d16269131890b20c25d0010d0dee170e1b50dd5902af64197d0dfbe1d73a970`)
- **Settings:** `dfs.blocksize=16777216` (`16 MB`), `dfs.replication=2`
- **FSCK Output:**
  - `Total blocks (validated): 11` (10 × `16,777,216` B + 1 × `5,122,721` B; avg `15,717,716` B)
  - `Number of data-nodes: 2` (`172.19.0.5:9866` and `172.19.0.6:9866`), every block `Live_repl=2`
  - `Under-replicated blocks: 0 (0.0 %)`, `Missing blocks: 0`, `Status: HEALTHY`

### 2. YARN MapReduce Jobs on 2M-Row Dataset
| Job | YARN Application ID | Maps / Reduces | Map Output (Pre-Combiner) | Combine Output (Post-Combiner) | Reduce Output | Output File |
|---|---|---|---|---|---|---|
| **Job 1: Event Metrics** (`mapper.py` + `reducer.py`) | `application_1796133510247_0007` | `11` / `1` | `16,109,491` | `7,126` (99.96% reduction) | `1,025` | `part-00000` |
| **Job 2A: Sessionizer** (`session_mapper.py` + `session_reducer.py`) | `application_1796133510247_0008` | `11` / `1` | `2,000,000` | `0` (no combiner) | `276,568` | `/ecommerce/out_sessions_raw` |
| **Job 2B: Session Agg + Bot + RFM** (`session_agg_mapper.py` + `session_agg_reducer.py`) | `application_1796133510247_0009` | `2` / `1` | `3,663,831` | `274,733` | `170,598` | `part-sessions` |
| **Job 3: Co-Purchase Pairs** (`copurchase_mapper.py` + `reducer.py`) | `application_1796133510247_0010` | `2` / `1` | `450,971` | `2,487` | `1,270` | `part-copurchase` |

- **Verified Output Highlights (`part-00000`, `part-sessions`, `part-copurchase`):**
  - **Event-level Funnel (`FUNNEL`):** `SEARCH: 982,025`, `VIEW: 708,062`, `ADD_TO_CART: 221,132`, `PURCHASE: 88,781`
  - **Hourly (`HOURLY`):** min `13,291` (`21:00 UTC`), max `174,750` (`15:00 UTC`), ratio `13.148`
  - **Product Views (`PROD_VIEW`):** min `2,485` (`P1049`), max `83,810` (`P1036`)
  - **Bot Filtering (`BOT_FILTER`):** `8,436` bot sessions excluded (`262,031` events excluded)
  - **Session-Based Funnel (`SESSION_FUNNEL`):** `SEARCH: 268,132`, `VIEW: 268,132`, `ADD_TO_CART: 164,258`, `PURCHASE: 77,615` (`28.95%` session conversion; `52.75%` session cart abandonment)
  - **Session Quality (`SESSION_QUALITY`):** Buyers `77,615` sessions (`662,556` events, `46,803,083` s total) vs Non-Buyers `190,517` sessions (`1,075,413` events, `70,749,523` s total)
  - **Co-Purchase (`PAIR`):** `1,219` product pairs across `164,258` baskets

### 3. Fault-Tolerance Verification (`datanode2` Failure & Recovery)
1. Stopped `datanode2` (`docker stop datanode2`) and waited `45`s (`dfs.namenode.heartbeat.recheck-interval=5000` configured in `docker-compose.yml`).
2. `hdfs fsck /ecommerce/raw/clickstream.csv`: reported `Number of data-nodes: 1`, `Total blocks (validated): 11`, **`Missing blocks: 0`**, `Status: HEALTHY`.
3. `hdfs dfs -cat /ecommerce/raw/clickstream.csv` streamed rows cleanly from the surviving DataNode.
4. Executed YARN MapReduce (`application_1796133510247_0012`, with `-D dfs.replication=1` for single-DN write output) while `datanode2` remained offline: `Launched map tasks=11`, `Map input records=2,000,001`, `Combine output records=7,126`, `Reduce output records=1,025`, **Exit Code `0` (`SUCCEEDED`)**.
5. Restarted `datanode2` (`docker start datanode2`): after 20s, `hdfs fsck` confirmed `Number of data-nodes: 2`, `Under-replicated blocks: 0 (0.0 %)`, `Missing blocks: 0`, `Status: HEALTHY`.

### 4. Scalability Benchmark (`benchmark.ps1`, 3 Runs per Size)
Raw CSV (`benchmark_results.csv`, UTF-8 without BOM, LF endings):
```csv
rows,run,file_size_bytes,block_count,elapsed_seconds
100000,1,8464412,1,18.72
100000,2,8464412,1,19.55
100000,3,8464412,1,18.47
1000000,1,85608659,6,39.68
1000000,2,85608659,6,41.69
1000000,3,85608659,6,37.71
2000000,1,172894881,11,68.99
2000000,2,172894881,11,73.94
2000000,3,172894881,11,66.92
```

| Scale | Rows | File Size | 16 MB Blocks | Run 1 / 2 / 3 (s) | Mean (s) | Stdev (s) | Mean Throughput |
|---|---|---|---|---|---|---|---|
| Small | `100,000` | `8.07 MB` | `1` | `18.72` / `19.55` / `18.47` | **`18.91 s`** | `0.57 s` | `5,288 rows/s` |
| Medium | `1,000,000` | `81.64 MB` | `6` | `39.68` / `41.69` / `37.71` | **`39.69 s`** | `1.99 s` | `25,195 rows/s` |
| Large | `2,000,000` | `164.89 MB` | `11` | `68.99` / `73.94` / `66.92` | **`69.95 s`** | `3.61 s` | `28,592 rows/s` |

---

## ⚠️ Known Limitations
1. **Distributed Storage, Single-Node Compute:** The cluster has **2 HDFS DataNodes** (`datanode1`, `datanode2`) for replicated block storage, but only **1 YARN NodeManager** (`nodemanager`), all running on one Docker host. Storage is distributed across two workers, while compute containers execute on a single NodeManager and share host CPU/disk.
2. **Single NameNode (Master SPOF):** There is no Standby NameNode or ZooKeeper Quorum Journal setup; if `namenode` fails, HDFS metadata becomes unavailable until restarted.
3. **Batch Processing & Synthetic Data:** Clicks are generated synthetically (`generate_data.py`) and processed in batch MapReduce jobs rather than streamed in real time.

---

## 🔒 Phase 4: Security Hardening (Express JWT, Helmet, CORS, Rate Limit, EC2 Firewall)

### 1. Changes Implemented
- **Express (`clickstream-ui/server/server.js`):**
  - Added `helmet` security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, CSP).
  - Restricted CORS via `ALLOWED_ORIGINS` (`http://localhost:4000`, `http://localhost:5173`, `http://127.0.0.1:4000`, `http://127.0.0.1:5173`).
  - Removed hardcoded fallback credentials; `DEMO_USER` and `DEMO_PASS` load exclusively from `.env` via `dotenv`, using constant-time comparison (`crypto.timingSafeEqual`).
  - Protected all `/api/*` endpoints except `/api/health` and `/api/login` with server-verified `jsonwebtoken` (`Authorization: Bearer <token>`).
  - Added `express-rate-limit` on `POST /api/login` (`10` attempts per `15` minutes).
- **React Client (`Login.jsx`, `services/api.js`):**
  - Removed prefilled credentials and demo credential auto-fill chip from `Login.jsx`.
  - Updated `fetchJson()` in `services/api.js` to attach the JWT `Bearer` header and redirect to `/login` on `401`.
- **EC2 Security Group (`README.md`):**
  - Restricted SSH (`22`), Hadoop NameNode UI (`9870`), and YARN ResourceManager UI (`8088`) to `<YOUR_IP>/32` (never `0.0.0.0/0`); only dashboard ports (`4000` / `8501`) remain public.

### 2. Verification Outputs
- **Frontend Build (`npm --prefix clickstream-ui run build`):** `dist/` built cleanly in `896ms` (Exit Code `0`).
- **Live Express Security Probe (port `4099`):**
  ```text
  health_status: 200 helmet_nosniff: nosniff x_frame: SAMEORIGIN
  unauth_summary_status: 401
  bad_cors_status: 500 acao: null
  good_cors_acao: http://localhost:5173
  login_status: 200 jwt_segments: 3
  auth_summary_status: 200
  rate_limit_status: 429
  ```
- **`.env` Tracking Check:** `.env` remains untracked (`git status` confirms `.env` is ignored).
- **Status:** **PASS**

---

## 🧠 Phase 5: Business Analytics Layer (`analytics/insights.py` + Express `/api/insights/*`)

### 1. Implemented Capabilities (Reading TSV Outputs Only)
- **Product Intelligence:** Revenue & unit rankings side by side (`rank_delta`), configurable `0–100` Product Score (`w_rev=0.50`, `w_v2c=0.25`, `w_c2p=0.25`) with top-10 `"Highly saleable"`, median-split Quadrants (`Stars`, `Hidden gems`, `Traffic traps`, `Dogs`), Pareto ABC (`80% / 15% / 5%`), and category-level price-band performance (`Budget`, `Mid`, `Premium`).
- **Frequently Bought Together:** Support, confidence, and lift from `PAIR` / `PAIR_ITEM` / `PAIR_BASKETS` (`lift > 1.0`, configurable `min_support`).
- **Customer & Behavior:** RFM segmentation (`Champions`, `Loyal`, `At-risk`, `One-time buyers`), session-based cart abandonment hot spots by category/device/city, device traffic vs. conversion share gap, and buyer vs. non-buyer session quality.
- **Time & Location:** IST peak hours per category and city, best category per city, and 7-day Simple Moving Average next-day demand forecast for top 5 products (with stated method and limits).
- **Quality & Risk + Recommendations:** 2-standard-deviation hourly anomaly detection, bot-session exclusion reporting (`8,436` sessions), and 12 dynamic plain-English recommendations ranked by impact.

### 2. Verification Outputs
- **Unit Tests (`python -B -m pytest -v -p no:cacheprovider`):** All generator, MapReduce, and insights tests pass (including tests on live cluster `part-*` files).
- **Live Express API Verification (`port 4098`, JWT-authenticated):**
  - `SUMMARY`: `source="live"`, `sessions=268132`, `conversionRate=28.95%`, `cartAbandonmentRate=52.75%`, `botSessionsExcluded=8436`, `peakHour=15` (`152,004` human events).
  - `PRODS`: `quadrants={"Stars":11,"Hidden gems":14,"Traffic traps":14,"Dogs":11}`, `abc={"A":18 (81.4%), "B":14 (13.61%), "C":18 (5.0%)}`.
  - `PAIRS`: `qualifying_count=2` (`P1005|P1025` lift `1.259`, `P1027|P1047` lift `1.075` across `164,258` baskets).
  - `CUST`: `Champions=9,359 (51.74% rev)`, `Loyal=10,373 (27.13% rev)`, `At-risk=3,822 (4.99% rev)`, `One-time buyers=12,531 (16.14% rev)`; Buyers `603.0s` / `8.54 events` vs Non-buyers `371.4s` / `5.64 events`.
  - `RECS`: `12` ranked dynamic insights generated.
- **Status:** **PASS**

---

## 🖥️ Phase 6: Dashboards Verification (React 19 + Streamlit)

### 1. Changes Implemented
- **React (`clickstream-ui/src/`):**
  - Added tabs: `Product Intelligence` (`ProductIntelligenceTab.jsx`), `Customers` (`CustomersTab.jsx`), `Time & Location` (`TimeLocationTab.jsx`), and `Recommendations` (`RecommendationsTab.jsx`) wired into `Home.jsx`.
  - Updated `SourceBadge.jsx` to render explicit `Live` vs. `Demo` badges on every KPI card and panel.
  - Updated `OverviewTab.jsx` with `"Metric definition:"` help text on every KPI card and ordered session-based funnel stages (`SEARCH` → `VIEW` → `ADD_TO_CART` → `PURCHASE`, plus event-level counts for reference).
- **Streamlit (`app.py`):**
  - Refactored to consume `analytics.insights.build_all_insights(".")` with 5 tabs (`Overview`, `Product Intelligence`, `Customers`, `Time & Location`, `Recommendations`), `Live (cluster output)` / `Demo (fallback data)` badges on cards, metric definition captions, and session-based ordered Funnel chart.

### 2. Verification Outputs
- **Frontend Build & Lint:**
  - `npm --prefix clickstream-ui run build`: `✓ built in 542ms`
  - `npm --prefix clickstream-ui run lint`: `Found 0 warnings and 0 errors.` (`32` files)
- **Live Express API Responses (`http://127.0.0.1:4000`, JWT-authenticated):**
  ```json
  LIVE_HEALTH: {"status":"HEALTHY","service":"clickstream-api","uptime":41}
  LIVE_SUMMARY: {"source":"live","totalEvents":2000000,"sessions":268132,"views":708062,"cartAdds":221132,"purchases":88781,"searches":982025,"conversionRate":28.95,"cartAbandonmentRate":52.75,"eventConversionRate":12.54,"eventAbandonmentRate":59.85,"botSessionsExcluded":8436,"peakHour":15,"peakEvents":152004}
  LIVE_FUNNEL: {"mode":"session-level","stages":[{"stage":"SEARCH","count":268132,"dropOff":0,"dropOffRate":0},{"stage":"VIEW","count":268132,"dropOff":103874,"dropOffRate":38.7},{"stage":"ADD_TO_CART","count":164258,"dropOff":86643,"dropOffRate":52.7},{"stage":"PURCHASE","count":77615,"dropOff":0,"dropOffRate":0}]}
  LIVE_CLUSTER: {"source":"hadoop","live":true,"status":"HEALTHY","liveNodes":2}
  ```
- **Streamlit Verification (`app.py`):**
  - `Streamlit AppTest`: `tabs=5 metrics=6 dataframes=10` (`Valid Human Sessions=268,132`, `Session Conversion Rate=28.95%`, `Session Cart Abandonment=52.75%`, `Bot Sessions Excluded=8,436`).
  - Live server probe (`streamlit run app.py --server.port 8501 --server.headless true`): `STREAMLIT_HTTP=200 len=5381`.
- **Status:** **PASS**

---

## 📚 Phase 7: Final Documentation & Verification Run
- Updated `README.md` with updated file structure (including `analytics/insights.py`, `insights.js`, new Analyzer tabs, `archive/`), updated REST API reference table (including `/api/metrics` and `/api/insights/*`), updated metric definitions, and a One-Page Viva Cheat Sheet.
- Final clean checks run post-Phase 7: `pytest`, `npm --prefix clickstream-ui run lint`, `npm --prefix clickstream-ui run build`.
- `python -B -m pytest -q -p no:cacheprovider`: `33 passed in 6.50s`
- `npm --prefix clickstream-ui run lint`: `Found 0 warnings and 0 errors.` (`32` files)
- `npm --prefix clickstream-ui run build`: `✓ built in 608ms`
- **Status:** **PASS**

---

# 🎓 Cloud Computing Syllabus Features (Units I–VI)

## 📌 Syllabus Phase 0: Host & Container Resource Baseline

- **Host Resources Available to Docker (`docker info`):**
  - `CPUs=16`, `MemTotal=8,008,667,136` bytes (`7.459 GiB`)
- **Container Status (`docker compose ps`):** All `5` containers (`namenode`, `datanode1`, `datanode2`, `resourcemanager`, `nodemanager`) `Up (healthy)`.
- **Unbounded Baseline (`docker stats --no-stream`):**
  - Every container showed `MEM LIMIT = 7.459GiB` (no cgroup isolation):
    - `namenode`: `372.9MiB / 7.459GiB` (`0.31%` CPU)
    - `datanode1`: `328.3MiB / 7.459GiB` (`0.39%` CPU)
    - `datanode2`: `272MiB / 7.459GiB` (`0.47%` CPU)
    - `resourcemanager`: `451MiB / 7.459GiB` (`0.98%` CPU)
    - `nodemanager`: `687.4MiB / 7.459GiB` (`0.80%` CPU)
- **End-to-End Baseline Check:**
  - `pytest`: `33 passed in 5.52s`
  - HDFS: `/ecommerce/raw/clickstream.csv` (`172,894,881` B) and `/ecommerce/out/part-00000` (`32,507` B) verified.
  - API (`/api/summary`): `source="live"`, `totalEvents=2000000`, `sessions=268132`, `conversionRate=28.95`, `cartAbandonmentRate=52.75`.

---

## 🧱 Syllabus Phase 1: Container Virtualization & cgroup Resource Limits (Unit II)

### 1. Configured cgroup Limits & Reservations (`docker-compose.yml`)
Sized within the measured `7.459 GiB` (`7,638 MiB`) / `16` CPU Docker host (total hard memory limit `7.25 GiB`):
- `namenode`: `640M` limit (`256M` reservation), `1.5` CPUs (`0.25` reserved)
- `datanode1`: `512M` limit (`256M` reservation), `1.0` CPU (`0.25` reserved)
- `datanode2`: `512M` limit (`256M` reservation), `1.0` CPU (`0.25` reserved)
- `resourcemanager`: `640M` limit (`256M` reservation), `1.5` CPUs (`0.25` reserved)
- `nodemanager`: `5G` (`5120M`) limit (`1536M` reservation, above `4096 MB` YARN container pool), `4.0` CPUs (`1.0` reserved)

### 2. Verification (`docker stats --no-stream` & `docker inspect`)
```text
NAME              MEM USAGE / LIMIT   Memory (bytes)   MemoryReservation   NanoCpus
namenode          311MiB / 640MiB     671088640        268435456           1500000000
datanode1         227.7MiB / 512MiB   536870912        268435456           1000000000
datanode2         230.4MiB / 512MiB   536870912        268435456           1000000000
resourcemanager   380.8MiB / 640MiB   671088640        268435456           1500000000
nodemanager       319.5MiB / 5GiB     5368709120       1610612736          4000000000
```
- **MapReduce Re-run under Limits:** `application_1796141813587_0001` (`LIMITS_MR_EXIT=0`, `Launched map tasks=11`, `Map input records=2000001`, `Combine output records=7126`, `Reduce output records=1025`).
- **API Verification:** `/api/summary` -> `source="live"`, `sessions=268132`, `conversionRate=28.95`.

### 3. Virtualization Note: Containers vs. VMs & cgroups
- **Containers (OS-level virtualization):** All 5 Hadoop nodes share the Docker Linux VM kernel and isolate CPU/memory via Linux **cgroups** (`HostConfig.Memory`, `HostConfig.NanoCpus`) and **namespaces** (PID, network, mount). This is **cgroup resource isolation**, not memory ballooning.
- **What a Hypervisor (VMs) would add:** A hypervisor (e.g., KVM, Xen, VMware ESXi) provides **hardware-level isolation** with a separate guest kernel per VM, strong security boundaries against kernel escapes, and dynamic hypervisor memory management techniques such as **memory ballooning** and live VM migration—at the cost of higher RAM/boot overhead.

---

## 📈 Syllabus Phase 2: Elastic Scaling (`scale` Profile, Balancer & Benchmarks — Unit II)

### 1. Elastic Scaling Configuration & Scripts
- Removed fixed `container_name` from worker services (`datanode1`, `datanode2`, `nodemanager`) in `docker-compose.yml` so workers can scale without name conflicts.
- Added `datanode3` (`512M` limit, `1.0` CPU) and `nodemanager2` (`2560M` limit, `2.0` CPUs, `2048 MB` YARN pool) under Compose profile `scale`, keeping default `docker compose up -d` at `2 DN + 1 NM`.
- Created [scripts/scale_cluster.ps1](file:///c:/Users/pravin%20bolshette/Downloads/new_folder/Desktop/Projects_sem5/Course_project/Cloud_Computing_CP/scripts/scale_cluster.ps1), [scripts/scale_cluster.sh](file:///c:/Users/pravin%20bolshette/Downloads/new_folder/Desktop/Projects_sem5/Course_project/Cloud_Computing_CP/scripts/scale_cluster.sh), [scripts/scale_down.ps1](file:///c:/Users/pravin%20bolshette/Downloads/new_folder/Desktop/Projects_sem5/Course_project/Cloud_Computing_CP/scripts/scale_down.ps1), and [scripts/scale_down.sh](file:///c:/Users/pravin%20bolshette/Downloads/new_folder/Desktop/Projects_sem5/Course_project/Cloud_Computing_CP/scripts/scale_down.sh) (with `HDFS_CONF_dfs_hosts_exclude=/etc/hadoop/dfs.exclude`).

### 2. Before / After `hdfs fsck` & `hdfs balancer` Output
- **Before Scale-Out (`2DN+1NM`):**
  ```text
  Status: HEALTHY
   Number of data-nodes:	2
   Total blocks (validated):	11 (avg. block size 15717716 B)
   Under-replicated blocks:	0 (0.0 %)
   Missing blocks:		0
  ```
- **After `scale_cluster.ps1` (`3DN+1NM` / `3DN+2NM`) + `hdfs balancer -threshold 1`:**
  ```text
  Live datanodes (3): 172.19.0.3:9866 (datanode2), 172.19.0.4:9866 (datanode1), 172.19.0.7:9866 (datanode3)
  Balancer: 0 over-utilized: [] / 0 underutilized: [] — The cluster is balanced. Balancing took 1.214 seconds (run 2: 1.514s)
  Status: HEALTHY | Number of data-nodes: 3 | Total blocks (validated): 11 | Under-replicated blocks: 0 (0.0 %) | Missing blocks: 0
  ```
- **After `scale_down.ps1`:** `datanode3` and `nodemanager2` stopped; `Live datanodes (2)` (`datanode1`, `datanode2`).

### 3. Elastic Scaling Benchmark (Same 2,000,000-Row Dataset, 3 Runs Each)
Updated `benchmark_results.csv` (UTF-8 without BOM, LF endings):

| Configuration | Run 1 (s) | Run 2 (s) | Run 3 (s) | Mean (s) | Stdev (s) | Speedup vs Baseline | Parallel Efficiency |
|---|---|---|---|---|---|---|---|
| `2DN+1NM` (Baseline) | `92.46` | `91.84` | `95.81` | **`93.37 s`** | `2.14 s` | `1.00x` | `100.0%` |
| `3DN+1NM` (+1 DataNode) | `95.12` | `97.82` | `98.48` | **`97.14 s`** | `1.78 s` | **`0.96x`** | `96.1%` |
| `3DN+2NM` (+1 DN, +1 NM) | `61.73` | `55.05` | `49.99` | **`55.59 s`** | `5.89 s` | **`1.68x`** | `84.0%` (2 NMs) |

### 4. Honest Scaling Analysis
- **Why `3DN+1NM` had a slight slowdown (`0.96x`):** Adding storage (`datanode3`) without adding compute (`nodemanager2`) leaves YARN's Map slot pool unchanged on a single NodeManager, while adding container/heartbeat overhead on the same host.
- **Why `3DN+2NM` achieved `1.68x` speedup (`84.0%` efficiency) instead of `2.00x`:**
  1. **Amdahl's Law:** Serial portions—YARN ApplicationMaster setup, JVM/Python startup, HDFS block metadata checks, and the single Reduce task (`1` reducer)—do not scale when adding a second NodeManager.
  2. **Shared Host Contention:** All containers still share the same single Docker host (`16` CPUs, `7.459 GiB` RAM, single disk I/O path), and `nodemanager2` has `2048 MB` YARN memory (`2` CPUs) compared to `nodemanager`'s `4096 MB` (`4` CPUs).

---

## 🔐 Syllabus Phase 3: VPC Network Segmentation & App-Tier Bastion (Unit VI)

### 1. Network Segmentation & Static IPAM (`docker-compose.yml`, `Dockerfile.dashboard`, `docker-compose.debug.yml`)
- **`public-tier` (`172.28.1.0/24`, external bridge):** Hosts only `dashboard-api` (`172.28.1.10`, publishing `0.0.0.0:4000->4000`).
- **`private-data-tier` (`172.28.2.0/24`, `internal: true`):** Isolates all Hadoop nodes (`namenode` `.10`, `datanode1` `.11`, `datanode2` `.12`, `datanode3` `.13`, `resourcemanager` `.20`, `nodemanager` `.21`, `nodemanager2` `.22`) and `dashboard-api` (`172.28.2.40`). No Hadoop ports are published to the host; `docker-compose.debug.yml` binds `9870`/`8088` strictly to `127.0.0.1` for optional local debugging.
- **Hostname-Check Fix:** Set `HDFS_CONF_dfs_namenode_datanode_registration_ip___hostname___check=false` on `namenode` so DataNodes registering by static IP on an `internal: true` Docker subnet without external DNS pass NameNode registration cleanly.

### 2. Verification Outputs (`(a)` through `(e)`)
- **(a) `docker network inspect`:**
  - `cloud_computing_cp_public-tier`: `Internal=false`, `Subnet=172.28.1.0/24`, `dashboard-api=172.28.1.10/24`
  - `cloud_computing_cp_private-data-tier`: `Internal=true`, `Subnet=172.28.2.0/24`, `namenode=172.28.2.10/24`, `datanode1=172.28.2.11/24`, `datanode2=172.28.2.12/24`, `resourcemanager=172.28.2.20/24`, `nodemanager=172.28.2.21/24`, `dashboard-api=172.28.2.40/24`
- **(b) Host Port Exposure Check:** `host_port_4000: OPEN`; `9000`, `9870`, `8088`: `CLOSED/BLOCKED(rc=10035)`
- **(c) NameNode JMX from `dashboard-api`:** `JMX_FROM_DASHBOARD: OK LiveNodesLen: 2`; `http://127.0.0.1:4000/api/cluster` -> `{"source":"hadoop","live":true,"liveNodes":2}`; `/api/summary` -> `{"source":"live","sessions":268132,"conversionRate":28.95}`
- **(d) Isolation Test (`public-tier` only container → DataNode `172.28.2.11:9864`):** `PUBLIC_TO_DATANODE_BLOCKED: TimeoutError`
- **(e) HDFS & MapReduce on Static IPs:**
  - `hdfs dfsadmin -report`: `Live datanodes (2)` (`172.28.2.11:9866`, `172.28.2.12:9866`)
  - `hdfs fsck /ecommerce/raw/clickstream.csv`: `HEALTHY`, `11` blocks, `0` under-replicated, `0` missing
  - YARN MapReduce (`application_1796143913744_0001`): `VPC_MR_EXIT=0`, `Launched map tasks=11`, `Map input records=2000001`, `Combine output records=7126`, `Reduce output records=1025`.

### 3. VPC Topology Diagram & Firewall Rule Table
```text
Internet / Host Browser (Public IP)
        │  TCP :4000 (HTTPS/HTTP)
        ▼
┌───────────────────────────────────────────────────────────┐
│  VPC CIDR: 172.28.0.0/16                                  │
│                                                           │
│  ┌─ Public Subnet: 172.28.1.0/24 (public-tier) ────────┐  │
│  │  [dashboard-api] 172.28.1.10 (Bastion / App Tier)   │  │
│  └──────────────────────────┬──────────────────────────┘  │
│                             │ Dual-homed NIC              │
│  ┌─ Private Subnet: 172.28.2.0/24 (internal: true) ────┐  │
│  │  [dashboard-api]   172.28.2.40                      │  │
│  │  [namenode]        172.28.2.10 (:9000, :9870)       │  │
│  │  [datanode1..3]    172.28.2.11-.13 (:9864, :9866)   │  │
│  │  [resourcemanager] 172.28.2.20 (:8032, :8088)       │  │
│  │  [nodemanager1..2] 172.28.2.21-.22 (:8042)          │  │
│  └─────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────┘
```

| Source (Cloud Term) | Destination | Port / Protocol | Action | Cloud Mapping |
|---|---|---|---|---|
| Internet / Host (`0.0.0.0/0`) | `dashboard-api` (`172.28.1.10`) | `4000 / TCP` | **ALLOW** | Public Subnet Security Group (App Tier) |
| Internet / Host (`0.0.0.0/0`) | `namenode` / `resourcemanager` | `9000, 9870, 8088 / TCP` | **DENY** | No IGW route / Private Subnet SG |
| Public-only client (`172.28.1.x`) | `datanode1..3` (`172.28.2.11-.13`) | `9864, 9866 / TCP` | **DENY** | `internal: true` network isolation |
| `dashboard-api` (`172.28.2.40`) | `namenode` (`172.28.2.10`) | `9870 / TCP` | **ALLOW** | Private Subnet SG (App → NameNode JMX) |
| Private nodes (`172.28.2.0/24`) | `namenode`, `resourcemanager`, `datanode*` | `9000, 8032, 9866 / TCP` | **ALLOW** | Intra-VPC Data-Tier Security Group |

---

## 🪪 Syllabus Phase 4: IAM Roles & Server-Side RBAC (Unit V)

### 1. Dual-Role JWT & RBAC Implementation (`auth.js`, `server.js`, `Login.jsx`, `Home.jsx`)
- Credentials loaded from `.env` (`ADMIN_USER`/`ADMIN_PASS` → `role: 'admin'`, `ANALYST_USER`/`ANALYST_PASS` → `role: 'analyst'`) and verified via `crypto.timingSafeEqual`. No prefilled credentials in `Login.jsx`.
- Middleware `createRequireAuth` + `requireRole('admin')` enforces RBAC server-side: `analyst` accesses business endpoints (`/api/summary`, `/api/funnel`, `/api/categories`, `/api/products`, `/api/devices`, `/api/locations`, `/api/hourly`, `/api/insights/*`); `admin` additionally accesses infrastructure/governance endpoints (`/api/cluster`, `/api/pipeline`, `/api/sla`, `/api/cost-estimate`, `/api/history`).
- UI displays the active IAM role in the header (`admin · Cloud Architect` vs `analyst · Business User`) and hides admin-only tabs from `analyst` (defense-in-depth, enforced by server `403`).

### 2. Verification Outputs
- **Unit Tests (`node --test clickstream-ui/server/auth.test.js`):** `3` tests passed (`authenticateCredentials`, `requireAuth` `401`, `requireRole` `403`/`200`) in `290ms`.
- **Live RBAC HTTP Verification (`http://127.0.0.1:4000`):**
  ```text
  1) no_token /api/cluster -> 401 {"ok":false,"error":"Authentication required"}
  2) analyst /api/summary -> 200 source=live sessions=268132
  3) analyst /api/cluster -> 403 {"ok":false,"error":"Forbidden: requires role [admin], current role is 'analyst'"}
  4) admin /api/cluster -> 200 source=hadoop liveNodes=2
  ```

### 3. Shared Responsibility Model (5 Lines)
1. **Provider / Docker & Host OS Layer:** Secures physical hardware, host kernel, Linux cgroup isolation, container runtime, and virtual bridge/VPC network enforcement (`internal: true`).
2. **Customer — Identity & Access (IAM):** Manages `ADMIN_*`/`ANALYST_*` secrets in `.env`, rotates `JWT_SECRET`, and enforces RBAC (`401`/`403`) on sensitive infrastructure routes.
3. **Customer — Network & Firewall Rules:** Configures VPC subnets (`public-tier` vs `private-data-tier`), keeps Hadoop/DB ports off the host, and restricts debug ports to `127.0.0.1`.
4. **Customer — Application & API Security:** Applies Helmet HTTP headers, strict CORS allowlists, login rate-limiting, and constant-time password checks.
5. **Customer — Data & Supply Chain:** Keeps `.env` untracked, validates MapReduce inputs/outputs, and applies `sslmode=require` when connecting to external managed DBs.

---

## 📊 Syllabus Phase 5: SLA Monitoring & Cloud Cost Estimator (Unit V)

### 1. Real SLA Rolling-Window Telemetry (`config/sla.json`, `clickstream-ui/server/sla_cost.js`, `GET /api/sla`)
- SLA targets (`config/sla.json`): availability `>= 99.9%`, API `p95 < 200 ms`, 2M-row MapReduce batch `< 60 s` over a `3600 s` rolling window (`min_sample_requests: 20`).
- **Observed Window Honesty:** All availability and latency figures are measured only over the observed rolling window; below `20` samples `/api/sla` explicitly reports `Insufficient data`.
- **Live HTTP Verification (`http://127.0.0.1:4000`, `2026-12-01`):**
  - Initial probe (`request_count = 8 < 20`): `200 OK` -> `"compliance": "Insufficient data"`, `"availability_pct": 100`, `"latest_batch_2m_seconds": 49.99` (`3DN+2NM`).
  - RBAC enforcement (`analyst` role): `/api/sla` -> `403`, `/api/cost-estimate` -> `403`.
  - After 22 additional requests (`request_count = 33 >= 20`, `error_5xx_count = 0`):
    ```json
    {
      "compliance": "Met",
      "observed_window_seconds": 3600,
      "request_count": 33,
      "availability_pct": 100,
      "latency_ms": { "p50": 5.48, "p95": 13.46, "p99": 883.41 },
      "latest_batch_2m_seconds": 49.99,
      "latest_batch_config": "3DN+2NM",
      "target_checks": { "availability_met": true, "p95_latency_met": true, "batch_runtime_met": true },
      "note": "Availability and latency figures are measured only over the observed rolling window."
    }
    ```

### 2. Cloud Cost & Billing Simulator (`config/pricing.json`, `GET /api/cost-estimate`)
- **Simulation Notice:** All cloud cost numbers are a **simulation** based on stated public on-demand pricing assumptions checked `2026-12-01` and measured 2M-row MapReduce mean runtime (`93.37 s` for `2DN+1NM`, `55.59 s` for `3DN+2NM`, `0.161 GB` raw dataset).
- Verified rates modeled across a 3-VM cluster (`vm_count = 3`) vs Local Docker (`$0.00`):
  | Environment / Provider | Instance (`us-central1` / `eastus` / `us-east-1`) | Cluster `$/hr` | Cost / 2M Run | Cost / 1M Rows | Monthly 24x7 (`730h`) | Monthly On-Demand (`30` runs) | Disk `repl=2` vs `repl=3` (`$/mo`, 50GB/DN) |
  |---|---|---|---|---|---|---|---|
  | **Local Docker** | Single-host Compose | `$0.0000` | `$0.000000` | `$0.000000` | `$0.00` | `$0.0000` | `$0.00` vs `$0.00` |
  | **GCP Compute Engine** | `e2-standard-2` (`$0.0670/hr`) | `$0.2010` | `$0.005213` | `$0.002607` | `$146.73` | `$0.1564` | `$10.00` vs `$15.00` (`$0.10` ASSUMED) |
  | **Azure Virtual Machines** | `Standard_B2ms` (`$0.0832/hr`) | `$0.2496` | `$0.006474` | `$0.003237` | `$182.21` | `$0.1942` | `$10.00` vs `$15.00` (`$0.10` ASSUMED) |
  | **AWS EC2 + EBS gp3** | `t3.large` (`$0.0832/hr`) | `$0.2496` | `$0.006474` | `$0.003237` | `$182.21` | `$0.1942` | `$8.00` vs `$12.00` (`$0.08` gp3 verified) |
- **Unit Tests & UI Build:** `node --test clickstream-ui/server/auth.test.js clickstream-ui/server/sla_cost.test.js` -> `5 passed`; `npm --prefix clickstream-ui run lint` -> `0 errors, 0 warnings`; `npm --prefix clickstream-ui run build` -> built cleanly (`642ms`); `pytest` -> `33 passed in 7.13s`.

---

## 🗄️ Syllabus Phase 6: Hybrid Cloud Curated SQL Tier (PostgreSQL / PaaS DBaaS)

### 1. Internal Private-Tier Database & Schema (`docker-compose.yml`, `database/schema.sql`, `scripts/load_to_postgres.py`)
- Added `postgres` (`postgres:15-alpine`, IP `172.28.2.30`) strictly to `private-data-tier` (`internal: true`) with **zero host port bindings** (`Ports={"5432/tcp":null}`), avoiding collision with any host database and enforcing VPC private-subnet isolation.
- Schema creates `runs(run_id, dataset_sha256, rows, elapsed_seconds, source, loaded_at)` and `curated_metrics(run_id, metric_type, key, value)`.
- `scripts/load_to_postgres.py` supports both private `DATABASE_URL` and managed external PaaS DBaaS URLs (e.g. Neon / Supabase with `?sslmode=require`), deterministic `run_id`, and `ON CONFLICT DO UPDATE` upserts.

### 2. Idempotency & SQL-vs-TSV Parity Proof
- **Run 1 & Run 2 (`docker compose exec -T dashboard-api python3 /workspace/scripts/load_to_postgres.py ...`):**
  - Run 1: `run_id="8d1626913189-4d45940c"`, `metrics_upserted=172893`, `db_runs_count=1`, `db_run_metrics_count=172893` (`1,025` `part-00000` + `1,270` `part-copurchase` + `170,598` `part-sessions`).
  - Run 2 (repeat on identical outputs): `db_runs_count=1`, `db_run_metrics_count=172893` (zero duplicate rows).
- **SQL vs `part-*` Parity Query (`curated_metrics` vs TSVs):**
  ```text
  CAT_PURCHASE: Books=28906, Electronics=8093, Fashion=24616, Home=14857, Sports=12309 (exact match)
  FUNNEL: SEARCH=982025, VIEW=708062, ADD_TO_CART=221132, PURCHASE=88781 (exact match)
  SESSION_FUNNEL: SEARCH=268132, VIEW=268132, ADD_TO_CART=164258, PURCHASE=77615 (exact match)
  SESSION_TOTAL: VALID=268132 (exact match)
  ```

### 3. Live API & Portal Verification (`GET /api/pipeline`, `GET /api/history`, `PipelineTab.jsx`)
- `analyst` role on `/api/pipeline` and `/api/history`: `403 Forbidden`.
- `admin` role `/api/pipeline`: `200 OK` (`postgres.connected=true`, `runs_stored=1`, all 4 tiers `ACTIVE`, topology `"Private cloud compute (Docker/IaaS) + managed database (PaaS/DBaaS) + web analytics portal (SaaS)"`).
- `admin` role `/api/history`: `200 OK`, returning enriched run `8d1626913189-4d45940c` (`rows=2000000`, `elapsed_seconds=49.99`, `views=708062`, `carts=221132`, `purchases=88781`, `total_sessions=268132`, `session_conversion_pct=28.95`).

---

## ✅ Syllabus Phase 7: End-to-End Reconciliation Verification
- **HDFS Integrity (`hdfs fsck /ecommerce/raw/clickstream.csv`):** `HEALTHY` (`172894881 B`, `11` blocks, `2` live DataNodes, average replication `2.0`, missing blocks `0`, corrupt blocks `0`).
- **YARN MapReduce Re-run (`application_1796143913744_0003`):** `PHASE7_YARN_EXIT=0`, `Launched map tasks=11`, `Rack-local map tasks=11`, `Map input records=2000001`, `Combine output records=7126`, `Reduce output records=1025`.
- **Test, Lint & Build Suite:**
  - `python -B -m pytest -q -p no:cacheprovider`: `33 passed in 12.05s`.
  - `node --test clickstream-ui/server/auth.test.js clickstream-ui/server/sla_cost.test.js`: `5 passed` (`auth` `3`, `sla_cost` `2`).
  - `npm --prefix clickstream-ui run lint` (`oxlint`): `0 warnings and 0 errors`.
  - `npm --prefix clickstream-ui run build` (`vite build`): `✓ built in 927ms`.
- **Live HTTP API Sweep (`http://127.0.0.1:4000`):** `/api/summary`, `/api/cluster`, `/api/sla`, `/api/cost-estimate`, `/api/pipeline`, and `/api/history` all returned `200 OK`.
