# E-Commerce Clickstream Log Analyzer with Multi-Node Hadoop & Streamlit Dashboard

A end-to-end Big Data & Cloud Computing pipeline that generates synthetic e-commerce clickstream logs, stores them in a multi-node **Apache Hadoop HDFS** cluster, processes aggregations using **Python MapReduce Streaming**, persists curated SQL history to **PostgreSQL (Private/PaaS Hybrid Tier)**, visualizes business metrics on **Streamlit** and **React 19 + Express**, and models cloud deployments across AWS, GCP, and Azure.

---

## ☁️ Cloud Computing Architecture & Service Models (Units I–VI)

### 1. IaaS vs. PaaS vs. SaaS Mapping in This Project
| Cloud Layer | Service Model | Component in `Cloud_Computing_CP` | Responsibility & Boundary |
|---|---|---|---|
| **Infrastructure (IaaS)** | Virtualized / Containerized Compute & Storage | Docker Compose HDFS (`namenode`, `datanode1..3`), YARN (`resourcemanager`, `nodemanager1..2`), cgroup CPU/RAM limits, Dual-CIDR VPC (`public-tier` + `private-data-tier`) | Admin manages nodes, OS/runtime packages, cgroups, block replication, and firewall rules. |
| **Platform (PaaS / DBaaS)** | Managed Execution & Structured SQL Tier | YARN MapReduce framework + `postgres` curated warehouse (`database/schema.sql`) supporting managed cloud PostgreSQL (Neon / Supabase via `DATABASE_URL` + `?sslmode=require`) | Provider/Platform manages runtime scheduling, SQL persistence, replication, and managed TLS backups. |
| **Software (SaaS)** | Role-Scoped Business Analytics Portal | Express JWT Gateway (`:4000`) + React 19 UI (Analyst BI Tabs + Admin Governance/SLA/Cost/Pipeline Tabs) & Streamlit UI | End users consume business insights in a browser via RBAC (`admin` vs `analyst`) with zero cluster access. |

### 2. Cluster Computing vs. Distributed Computing & Deployment Models
- **Cluster Computing:** Tightly coupled homogeneous Hadoop containers (`datanode1..3`, `nodemanager1..2`) running inside one local Docker host on `private-data-tier` (`172.28.2.0/24`) coordinated by centralized masters (`namenode`, `resourcemanager`).
- **Distributed Computing:** HDFS splits `clickstream.csv` into `16 MB` replicated blocks across independent DataNode storage volumes (`hadoop_datanode1..3`), while MapReduce distributes Map/Reduce tasks across DataNodes with data locality and tolerates node failure without losing blocks.
- **Deployment Topologies:**
  - **Private Cloud (Default):** Self-hosted containerized Hadoop + PostgreSQL on `private-data-tier` (`internal: true`), shielded behind `dashboard-api`.
  - **Hybrid Cloud (Supported Today):** Private Hadoop batch compute (`HDFS + YARN`) pushes curated SQL summaries (`scripts/load_to_postgres.py`, ~`173K` rows) into an external managed PaaS database (e.g., Neon/Supabase `?sslmode=require`) served via the React portal.
  - **Public Cloud Model:** Modeled in `config/pricing.json` and `/api/cost-estimate` for AWS EC2 (`t3.large`), GCP (`e2-standard-2`), and Azure (`Standard_B2ms`).

---

## 🚀 Step 1: Generate Synthetic Clickstream Dataset

Run `generate_data.py` to generate 100,000+ realistic e-commerce clickstream log rows with session-level funnel rules.

### Prerequisites
- Python 3.8+
- Required libraries: `faker` (optional), standard libraries `csv`, `random`, `uuid`, `datetime`

### Command
```bash
python generate_data.py --rows 2000000 --seed 42
```
Produces `clickstream.csv` and `clickstream_manifest.json` (recording row count, SHA-256 checksum, seed, and UTC date range).

### Dataset Schema (`clickstream.csv`)
| Column | Type | Example | Description |
|---|---|---|---|
| `event_id` | String | `E100001` | Unique event ID |
| `user_id` | String | `U10001` | User ID (`U10001`–`U60000`, scaled by row count) |
| `session_id` | String | `S1001` | Session ID (`S1001` onward; 3–15 events per normal session) |
| `timestamp` | ISO String | `2026-11-23T14:30:00Z` | UTC timestamp spanning 7 days (`2026-11-23T00:00:00Z` to `2026-11-29T23:59:59Z`), driven by an IST diurnal curve |
| `action` | Enum | `SEARCH`, `VIEW`, `ADD_TO_CART`, `PURCHASE` | Ordered session funnel action |
| `product_id` | String | `P1024` | Product ID (`P1001` to `P1050`, Zipf popularity) |
| `category` | String | `Electronics`, `Fashion`, `Home`, `Sports`, `Books` | Fixed product category |
| `price` | Float | `299.99` | Fixed product price |
| `device` | Enum | `Mobile`, `Desktop`, `Tablet` | User device (~60% Mobile) |
| `location` | Enum | `Pune`, `Mumbai`, `Delhi`, `Bangalore`, `Hyderabad` | User location |

> 💡 **Session Funnel Logic Enforced**: Normal sessions contain 3–15 ordered events (`SEARCH` → `VIEW` → `ADD_TO_CART` → `PURCHASE`), where every cart addition and purchase references a product viewed earlier in the same session. Approximately 3% of sessions simulate high-velocity bot scraping.

---

## 🐳 Step 2: Configure Multi-Node Hadoop Cluster

The multi-node Hadoop 3.x cluster is containerized with Docker Compose.

### Cluster Profiles, Topology & VPC Firewall (`docker-compose.yml`)
- **Networks:** Dual-CIDR segmentation (`public-tier: 172.28.1.0/24` and `private-data-tier: 172.28.2.0/24` with `internal: true`).
- **Compose Profiles:**
  - **Default (`docker compose up -d`):** `namenode` (`.2.10`), `datanode1` (`.2.11`), `datanode2` (`.2.12`), `resourcemanager` (`.2.20`), `nodemanager` (`.2.21`), `postgres` (`.2.30`), `dashboard-api` (`172.28.1.10` + `172.28.2.40`).
  - **Elastic Scale (`docker compose --profile scale up -d`):** adds `datanode3` (`.2.13`) and `nodemanager2` (`.2.22`). Managed cleanly via `scripts/scale_cluster.{ps1,sh}` and `scripts/scale_down.{ps1,sh}`.
  - **Debug (`docker compose -f docker-compose.yml -f docker-compose.debug.yml up -d`):** temporarily binds `127.0.0.1:9870` (NameNode UI) and `127.0.0.1:8088` (YARN UI) to localhost only.

| Service | Tier / IP | Exposed Host Ports | Firewall Rule |
|---|---|---|---|
| `dashboard-api` | `public-tier` (`172.28.1.10`) + `private-data-tier` (`172.28.2.40`) | `4000:4000` | Public ingress allowed on `:4000` |
| `namenode`, `datanode1..3` | `private-data-tier` (`172.28.2.10-.13`) | None (default) | Blocked from host & `public-tier` |
| `resourcemanager`, `nodemanager*` | `private-data-tier` (`172.28.2.20-.22`) | None (default) | Blocked from host & `public-tier` |
| `postgres` | `private-data-tier` (`172.28.2.30`) | None | Reachable only inside `private-data-tier` (`5432`) |

### Cluster Operations Commands

#### 1. Start Cluster
```bash
docker compose up -d
```

#### 2. Verify Connected Nodes
```bash
# Check Docker status
docker compose ps

# Verify HDFS DataNodes connected via NameNode CLI
docker exec -it namenode hdfs dfsadmin -report
```

#### 3. Access NameNode Container via Bash
```bash
docker exec -it namenode bash
```

### Container Virtualization & cgroup Resource Isolation (Unit II)
- Each service defines `deploy.resources` limits and reservations (`namenode` `640M`/`1.5` CPU, `datanode1`/`2` `512M`/`1.0` CPU, `resourcemanager` `640M`/`1.5` CPU, `nodemanager` `5G`/`4.0` CPU above its `4096 MB` YARN pool).
- **Containers vs. VMs:** Containers use Linux **cgroups** for CPU/memory resource isolation and **namespaces** for process/network isolation on a shared kernel (this is **cgroup resource isolation**, not hypervisor memory ballooning). A **hypervisor** (VMs) would add full hardware virtualization, separate guest OS kernels, stronger tenant isolation, and hypervisor techniques like memory ballooning at higher memory/boot overhead.

---

## 📥 Step 3: Ingest Data into HDFS & Test Fault Tolerance

### Step-by-Step Command Guide

#### 1. Copy CSV from Host to NameNode Container
```bash
docker cp clickstream.csv namenode:/tmp/clickstream.csv
```

#### 2. Create HDFS Directory & Upload CSV (Replication Factor = 2)
```bash
# Inside NameNode or via docker exec
docker exec -it namenode hdfs dfs -mkdir -p /ecommerce/raw/
docker exec -it namenode hdfs dfs -D dfs.replication=2 -put -f /tmp/clickstream.csv /ecommerce/raw/clickstream.csv
```

#### 3. Inspect File Blocks, Block Locations & Health Status
```bash
docker exec -it namenode hdfs fsck /ecommerce/raw/clickstream.csv -files -blocks -locations
```

#### 4. Fault Tolerance Demonstration
To demonstrate fault tolerance, manually stop `datanode2` and verify data accessibility from `datanode1`:

```bash
# 1. Stop DataNode 2
docker stop datanode2

# 2. Verify HDFS is still operational and serving clickstream.csv from DataNode 1
docker exec -it namenode hdfs dfs -cat /ecommerce/raw/clickstream.csv | head -n 10

# 3. Check HDFS health report (shows 1 Live DataNode, file still accessible)
docker exec -it namenode hdfs fsck /ecommerce/raw/clickstream.csv

# 4. Restart DataNode 2 after test
docker start datanode2
```

---

## ⚡ Step 4: Python MapReduce Streaming Jobs

The MapReduce pipeline runs on YARN using Python 3.5.3-compatible Hadoop Streaming scripts (LF line endings, Hadoop Streaming counters, and combiner support).

### 1. Job 1 — Event-Level Metrics (`mapper.py` + `reducer.py`)
- Validates lines and timestamps strictly, emitting Hadoop counters (`Clickstream,malformed_lines` and `Clickstream,bad_timestamp`) instead of silent fallbacks.
- Uses `-combiner "python3 reducer.py"` with `-D stream.num.map.output.key.fields=2` and `-D stream.num.reduce.output.key.fields=2` to reduce shuffle volume before the final reducer.
- Emits `<METRIC>\t<KEY>\t<VALUE>` records for `FUNNEL`, `HOURLY`, `HOURLY_PURCHASE`, `DAY_EVENTS`, `DAY_PURCHASE`, `PROD_*`, `CAT_*`, `DEVICE_*`, `LOC_*`, `CAT_IST_HOUR`, `LOC_IST_HOUR`, `LOC_CAT_*`, and `PROD_DAY_PURCHASE`.

### 2. Job 2A / 2B — Session Funnel, Bot Filtering & RFM (`session_*.py`)
- **Job 2A (`session_mapper.py` + `session_reducer.py`)**: Keys by `session_id` and emits one summary line per session (stages reached, event count, duration, `user_id`, `device`, `city`, revenue, basket items, and bot flags for sessions with `>= 20` events and `> 12` events/min).
- **Job 2B (`session_agg_mapper.py` + `session_agg_reducer.py`)**: Produces `part-sessions` with `SESSION_FUNNEL`, `BOT_FILTER`, `BOT_ADJ_*`, `SESSION_QUALITY`, `SESSION_*_CARTED`/`ABANDONED`, and per-user RFM accumulators (`USER_SESSIONS`, `USER_ORDERS`, `USER_REVENUE`, `USER_LAST_DAY`).

### 3. Job 3 — Co-Purchase Pairs (`copurchase_mapper.py` + `reducer.py`)
- Reads Job 2A's per-session output (excluding bot sessions) and emits `PAIR\t<P1>|<P2>\t1`, `PAIR_ITEM`, and `PAIR_BASKETS` into `part-copurchase`.

### 4. Parity Verification (`parity_check.py`)
- Verifies exact mathematical parity between the Hadoop Streaming MapReduce pipeline and independent `pandas` `groupby` aggregations on the same CSV (`python parity_check.py --csv <path>`).

---

## 📊 Step 5: Streamlit Interactive Dashboard

The Streamlit dashboard (`app.py`) consumes `analytics/insights.py` (reading `part-*` TSV outputs only) across 5 tabs (`Overview`, `Product Intelligence`, `Customers`, `Time & Location`, `Recommendations`), displaying `Live (cluster output)` / `Demo (fallback data)` badges, metric definitions, and a session-based Funnel chart.

### Run Dashboard Locally
```bash
pip install -r requirements.txt
streamlit run app.py
```

---

## ☁️ Step 6: Deploy to Cloud VM (AWS EC2 / GCP)

### 1. AWS Security Group Configuration
In the AWS EC2 Console, configure Inbound Rules for your Security Group:

| Type | Protocol | Port Range | Source | Description |
|---|---|---|---|---|
| Custom TCP | TCP | `4000` | `0.0.0.0/0` | Clickstream React Dashboard & Auth API (public) |
| Custom TCP | TCP | `8501` | `0.0.0.0/0` | Streamlit Dashboard (public, if enabled) |
| Custom TCP | TCP | `9870` | `<YOUR_IP>/32` | Hadoop NameNode Web UI (restricted to admin IP) |
| Custom TCP | TCP | `8088` | `<YOUR_IP>/32` | YARN ResourceManager UI (restricted to admin IP) |
| SSH | TCP | `22` | `<YOUR_IP>/32` | Remote Terminal Access (restricted to admin IP) |

### 2. Server Setup Commands (Ubuntu 22.04 LTS)

SSH into your EC2 instance (`t3.xlarge` or `t2.medium` with swap space):

```bash
# Update System Packages
sudo apt update && sudo apt upgrade -y

# Configure 4GB Swap Space (Recommended for t2.medium)
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Install Docker & Docker Compose
sudo apt install -y docker.io docker-compose git python3-pip
sudo usermod -aG docker ubuntu
newgrp docker

# Clone / Copy Project Repository
git clone <your-repo-url> ecom-clickstream
cd ecom-clickstream

# Install Python Requirements for Dashboard
pip3 install -r requirements.txt
```

### 3. Run Pipeline in Headless / Detached Mode

#### Option A: Using `systemd` Service
Create systemd service `/etc/systemd/system/streamlit-dashboard.service`:
```ini
[Unit]
Description=Streamlit E-Commerce Dashboard
After=network.target

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/ecom-clickstream
ExecStart=/home/ubuntu/.local/bin/streamlit run app.py --server.port 8501 --server.address 0.0.0.0
Restart=always

[Install]
WantedBy=multi-user.target
```

Enable & start service:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now streamlit-dashboard
```

#### Option B: Using `tmux`
```bash
# Start a detached tmux session
tmux new-session -d -s dashboard 'streamlit run app.py --server.port 8501 --server.address 0.0.0.0'
```

### 4. Access Live Public Application
Open your web browser and navigate to:
- **Modern React Dashboard**: `http://<EC2-PUBLIC-IP>:4000` (or `5173` in development)
- **Clickstream REST API**: `http://<EC2-PUBLIC-IP>:4000/api`
- **Streamlit Dashboard**: `http://<EC2-PUBLIC-IP>:8501`
- **Hadoop NameNode UI**: `http://<EC2-PUBLIC-IP>:9870`
- **YARN Resource UI**: `http://<EC2-PUBLIC-IP>:8088`

---

## ⚡ Step 7: Modern Enterprise React Analytics Dashboard (Single-Port & Dev)

The repository includes a modern, production-grade presentation layer built with **React 19**, **Vite**, **Express 5**, **Recharts**, and **Three.js / React Three Fiber**.

### 🌟 Key Highlights & Visual Architecture
- **Accessible 5-Tab Navigation**: `Overview`, `Categories`, `Products`, `Behavior`, and `Cluster Health` with full ARIA semantics and arrow-key cycling.
- **Hardware-Accelerated TiltCard**: Zero-React-state parallax tilt loop running via `requestAnimationFrame` with lerped mouse tracking and specular glare.
- **Pure-CSS Layered Isometric Views**: 2.5D layered isometric stacks for Funnel and Cluster tiers (`transform-style: preserve-3d`) with instant flat-view toggles.
- **3D Spatial Topology (WebGL)**: Interactive 3D Hadoop cluster model (`ClusterScene3D.jsx`) featuring glowing master nodes, 11 orbiting block satellites per DataNode, animated heartbeat beams, and live failover simulation.
- **Interactive Friction Diagnostics**: Dynamic identification of products suffering discovery-to-checkout drop-off using parametric percentile thresholds.

---

### 🚀 Running the Modern Dashboard

#### Mode A: Production Single-Port Serving (Recommended)
Builds the client SPA into static assets and serves both the REST API and the SPA from port `4000`:
```bash
# 1. Build the Vite frontend
npm --prefix clickstream-ui run build

# 2. Launch Express REST API & SPA Server
PORT=4000 node clickstream-ui/server/server.js
```
Open **`http://localhost:4000`** in your browser. All API requests (`/api/*`) are handled natively, and all client route transitions fallback seamlessly to `index.html`.

#### Mode B: Local Development Workflow (Dual-Port with Hot Reload)
Run the backend REST API and the Vite development server concurrently:

**Terminal 1 (REST API Gateway):**
```bash
node clickstream-ui/server/server.js
# Serves REST API on http://localhost:4000
```

**Terminal 2 (Vite Hot-Reload Dev Server):**
```bash
npm --prefix clickstream-ui run dev
# Serves UI on http://localhost:5173 (proxies /api requests to port 4000)
```
Open **`http://localhost:5173`** in your browser.

---

## 📡 REST API Reference

All `/api/*` endpoints except `/api/health` and `/api/login` require a signed JWT (`Authorization: Bearer <token>`), protected with Helmet headers, restricted CORS, and login rate limiting:

| Endpoint | Method | Auth | Description | Data Source |
|---|---|---|---|---|
| `/api` | `GET` | JWT | API status, version, and catalog of registered endpoints | Internal |
| `/api/health` | `GET` | Public | Service liveness, uptime, and health status | System |
| `/api/login` | `POST` | Public | JWT authentication using `ADMIN_*` or `ANALYST_*` credentials from `.env` (rate-limited, returns `role`) | Auth |
| `/api/summary` | `GET` | JWT | Session-based & event-level executive KPIs, bot exclusion count, peak hour | `part-*` / Demo |
| `/api/categories` | `GET` | JWT | 5-category performance matrix (views, carts, purchases, conversion rates) | `part-00000` / Demo |
| `/api/products` | `GET` | JWT | Catalog metrics with configurable Score, Pareto ABC, and median Quadrants | `part-00000` / Demo |
| `/api/devices` | `GET` | JWT | Device traffic and conversion breakdown (`Mobile`, `Desktop`, `Tablet`) | `part-00000` / Demo |
| `/api/locations` | `GET` | JWT | City performance across `Mumbai`, `Delhi`, `Bangalore`, `Hyderabad`, `Pune` | `part-00000` / Demo |
| `/api/hourly` | `GET` | JWT | 24-hour bot-filtered diurnal traffic curve with peak hour | `part-*` / Demo |
| `/api/funnel` | `GET` | JWT | Ordered session-based conversion funnel (`SEARCH` → `VIEW` → `ADD_TO_CART` → `PURCHASE`) + event-level reference | `part-sessions` / Demo |
| `/api/cluster` | `GET` | JWT (`admin`) | Live NameNode JMX probe (DataNodes, capacity, blocks) with simulated fallback | Hadoop JMX / Simulated |
| `/api/pipeline` | `GET` | JWT (`admin`) | Hybrid 4-tier architecture status & Postgres connection probe | Internal + PostgreSQL |
| `/api/history` | `GET` | JWT (`admin`) | Historical curated batch runs and conversion comparisons from PostgreSQL | PostgreSQL (`runs` + `curated_metrics`) |
| `/api/sla` | `GET` | JWT (`admin`) | Observed rolling-window SLA telemetry (`availability`, `p50/p95/p99`, 2M batch compliance) | Rolling Window + `config/sla.json` |
| `/api/cost-estimate` | `GET` | JWT (`admin`) | Simulated 3-VM vs Local Docker cost comparison across GCP, Azure, and AWS | `config/pricing.json` + `benchmark_results.csv` |
| `/api/metrics` | `GET` | JWT | Backward-compatible summary + hourly + top 8 products payload | `part-00000` / Demo |
| `/api/insights` | `GET` | JWT | Complete Business Analyzer bundle (all 6 insight groups) | `part-*` / Demo |
| `/api/insights/products` | `GET` | JWT | Revenue vs. unit rankings, Product Score (`?wRev=&wV2c=&wC2p=`), Quadrants, ABC, price bands | `part-*` / Demo |
| `/api/insights/pairs` | `GET` | JWT | Frequently bought together pairs (`support`, `confidence`, `lift > 1`, `?minSupport=`) | `part-copurchase` / Demo |
| `/api/insights/customers` | `GET` | JWT | RFM segments, session cart abandonment hot spots, device gap, session quality | `part-*` / Demo |
| `/api/insights/time-location` | `GET` | JWT | IST peak hours per category/city, best category per city, 7-day SMA demand forecast | `part-00000` / Demo |
| `/api/insights/quality` | `GET` | JWT | 2-sigma hourly traffic anomalies and excluded bot-session counts | `part-*` / Demo |
| `/api/insights/recommendations` | `GET` | JWT | Ranked plain-English recommendations derived dynamically from computed metrics | `part-*` / Demo |

---

## 📐 Business Metric Definitions & Diagnostic Formulas

1. **Session Conversion Rate (Primary):** $\left(\frac{\text{Purchasing Sessions}}{\text{Total Valid Human Sessions}}\right) \times 100\%$ (Event-level conversion $\frac{\text{Purchases}}{\text{Views}} \times 100\%$ is also tracked separately).
2. **Session Cart Abandonment Rate:** $\left(\frac{\text{Carted Sessions Without Purchase}}{\text{Total Carted Sessions}}\right) \times 100\%$.
3. **Product Score (0–100):** Weighted blend of min-max normalized revenue ($0.50$), view-to-cart rate ($0.25$), and cart-to-purchase rate ($0.25$); top 10 labeled `Highly saleable`.
4. **Product Quadrants (Median Split):** Splits products at median views and median conversion into **Stars** (high/high), **Hidden gems** (low views / high conv), **Traffic traps** (high views / low conv), and **Dogs** (low/low).
5. **Pareto / ABC:** Cumulative revenue ranking (`A` = first 80%, `B` = next 15%, `C` = final 5%).
6. **Co-Purchase Lift:** $\text{Lift}(A,B) = \frac{P(A \cap B)}{P(A)\cdot P(B)}$ filtered for `lift > 1.0` and minimum support.

---

## 🛠 Complete Project File Structure
```
Cloud_Computing_CP/
├── generate_data.py          # Reproducible 7-day clickstream generator (--rows, --seed)
├── clickstream_manifest.json # Dataset metadata (rows, sha256, seed, date_range)
├── mapper.py                 # Hadoop Streaming Mapper (event-level metrics + counters)
├── reducer.py                # Hadoop Streaming Combiner & Reducer (int & float)
├── session_mapper.py         # Session Job A Mapper (keys by session_id)
├── session_reducer.py        # Session Job A Reducer (session summary + bot detection)
├── session_agg_mapper.py     # Session Job B Mapper (SESSION_FUNNEL, BOT_FILTER, RFM)
├── session_agg_reducer.py    # Session Job B Reducer (sums metrics, max USER_LAST_DAY)
├── copurchase_mapper.py      # Co-purchase Mapper (PAIR product pairs)
├── parity_check.py           # MapReduce vs. pandas groupby exact parity verifier
├── benchmark.ps1             # 3-run scalability benchmark (100K / 1M / 2M)
├── benchmark_results.csv     # Multi-config YARN scaling timings (UTF-8 no-BOM, LF)
├── docker-compose.yml        # Dual-CIDR VPC + HDFS/YARN/Postgres/API + scale profile
├── docker-compose.debug.yml  # Localhost-only 127.0.0.1:9870 / 8088 debug override
├── Dockerfile.dashboard      # Multi-stage React + Express API + Python/psycopg2 image
├── config/
│   ├── sla.json              # SLA targets (99.9% avail, <200ms p95, <60s 2M batch)
│   └── pricing.json          # Cloud pricing simulation rates (GCP, Azure, AWS)
├── database/
│   └── schema.sql            # Curated SQL schema (runs + curated_metrics)
├── scripts/
│   ├── scale_cluster.{ps1,sh}# Elastic scale-up + hdfs balancer scripts
│   ├── scale_down.{ps1,sh}   # Graceful DataNode decommission scripts
│   └── load_to_postgres.py   # Idempotent HDFS TSV -> PostgreSQL ETL loader
├── docker/hadoop-python/     # Custom Dockerfiles adding Python 3 to NameNode/NodeManager
├── analytics/
│   └── insights.py           # Python Business Analyzer (reads TSV outputs only)
├── app.py                    # Streamlit + Plotly dashboard (5 Analyzer tabs, port 8501)
├── tests/                    # Active pytest suite (generator, MapReduce/parity, insights)
├── pytest.ini                # Scopes pytest to tests/ (excludes archive/)
├── archive/                  # Archived legacy/unused code (src/, config/, database/, scripts/)
├── EVIDENCE.md               # Syllabus-mapped single-source-of-truth verification log
├── README.md                 # Project runbook, API reference & viva cheat sheet
└── clickstream-ui/           # React 19 + Vite + Express 5 + Three.js + Recharts
    ├── server/
    │   ├── server.js         # Dual-homed JWT API, RBAC, SLA, Cost & SQL history routes
    │   ├── auth.js           # Constant-time IAM credential & role enforcement
    │   ├── sla_cost.js       # Rolling-window SLA tracker & multi-cloud cost simulator
    │   └── insights.js       # JS Business Analyzer matching analytics/insights.py
    └── src/
        ├── pages/
        │   ├── Login.jsx     # Env-authenticated login form (no prefilled secrets)
        │   ├── Home.jsx      # 3D Hero, role badge & RBAC-gated WAI-ARIA tabs
        │   └── tabs/         # Overview, ProductIntelligence, Customers, TimeLocation, Recommendations, Categories, Cluster, Pipeline
        └── components/       # TiltCard, IsometricFunnel, IsometricCluster, ClusterScene3D, HeroScene3D, SourceBadge
```

---

## 🎓 One-Page Viva Cheat Sheet

### 1. Seven Syllabus Features (3-Line Summary: What · Why · How Proved)
1. **Container cgroup Resource Isolation (`docker-compose.yml` — Unit II)**
   - *What:* Enforces explicit CPU and memory limits/reservations across NameNode (`640M`), DataNodes (`512M`), ResourceManager (`640M`), NodeManagers (`5G`/`2.5G`), Postgres (`256M`), and API (`512M`).
   - *Why:* Prevents noisy-neighbor OOM crashes on shared host RAM (`7.459 GiB`) and demonstrates OS-level container virtualization vs. hypervisor VMs.
   - *How Proved:* `docker inspect` (`Memory` / `NanoCpus` fields), `docker stats --no-stream`, and successful 2M-row YARN job execution under cgroup limits.
2. **Elastic Cluster Scaling & Benchmarks (`scale` profile + `scripts/scale_*.ps1` — Unit II)**
   - *What:* Adds optional `datanode3` and `nodemanager2` under Compose profile `scale`, plus scale-up (`hdfs balancer`) and graceful DataNode decommission scripts.
   - *Why:* Tests horizontal capacity and block rebalancing empirically against Amdahl's Law on shared hardware.
   - *How Proved:* `hdfs fsck` (`2 -> 3` live DNs), `hdfs balancer` output, and 3-run benchmarks (`2DN+1NM`: `93.37s`, `3DN+1NM`: `97.14s` `0.96x`, `3DN+2NM`: `55.59s` `1.68x`, `84%` efficiency).
3. **Dual-CIDR VPC Segmentation & Firewalling (`docker-compose.yml` — Unit VI)**
   - *What:* Isolates `public-tier` (`172.28.1.0/24`) from `internal: true` `private-data-tier` (`172.28.2.0/24`), with only `dashboard-api` (`4000`) dual-homed as the public gateway.
   - *Why:* Prevents direct Internet/host exposure of Hadoop RPC/HTTP ports (`9000`, `9870`, `8088`) and PostgreSQL (`5432`).
   - *How Proved:* `docker network inspect`, host port denial checks, public-only `node:22-alpine` blocked (`TimeoutError`) reaching `172.28.2.11:9864`, while `dashboard-api` probes `namenode` live.
4. **IAM Roles & Server-Side RBAC (`auth.js`, `server.js`, `Home.jsx` — Unit V)**
   - *What:* Dual env credentials (`admin` / `analyst`) verified via `crypto.timingSafeEqual`, signed JWTs with `role`, and `requireRole('admin')` guarding infra/governance routes.
   - *Why:* Separates business analysts from cluster administration, SLA telemetry, cost modeling, and SQL run history (least privilege).
   - *How Proved:* `node --test auth.test.js` (`3 passed`) and live HTTP checks (`401` no token, `200` analyst `/api/summary`, `403` analyst `/api/cluster`/`/api/sla`/`/api/history`, `200` admin).
5. **Rolling-Window SLA Compliance Monitor (`sla_cost.js`, `config/sla.json`, `/api/sla` — Unit V)**
   - *What:* Tracks HTTP API latency (`p50/p95/p99`) and `5xx` error rates over a `3600 s` window (`min_sample_requests=20`) alongside latest 2M batch duration.
   - *Why:* Measures operational SLAs honestly (`Insufficient data` below `20` requests; `Met` vs `Breached` strictly over the observed window).
   - *How Proved:* `sla_cost.test.js` unit tests + live `/api/sla` transition from `Insufficient data` (`8` reqs) to `Met` (`33` reqs, `100%` avail, `p95=13.46 ms`, batch `49.99 s`).
6. **Multi-Cloud Cost & Billing Simulator (`config/pricing.json`, `/api/cost-estimate` — Unit V)**
   - *What:* Computes simulated job-run, 1M-row, monthly 24x7 vs. on-demand (30 runs), and `repl=2` vs. `repl=3` storage costs for GCP (`e2-standard-2`), Azure (`Standard_B2ms`), AWS (`t3.large` + EBS `gp3`) vs. `$0` Local Docker.
   - *Why:* Quantifies FinOps trade-offs between always-on Hadoop clusters and ephemeral on-demand batch execution.
   - *How Proved:* Public prices cited with `2026-12-01` date + `ASSUMED` storage disclaimers, `sla_cost.test.js` determinism test, and live `/api/cost-estimate` table in `ClusterTab.jsx`.
7. **Hybrid Cloud Curated SQL Tier (`postgres`, `database/schema.sql`, `scripts/load_to_postgres.py`, `/api/history` — Units I & III)**
   - *What:* Persists MapReduce run provenance (`runs`) and `172,893` aggregated metrics (`curated_metrics`) into private PostgreSQL (`172.28.2.30:5432`) with TLS support (`?sslmode=require`) for cloud DBaaS (Neon/Supabase).
   - *Why:* Connects Private IaaS Hadoop batch storage to PaaS/DBaaS SQL warehousing for durable run-over-run comparisons in the SaaS UI (`PipelineTab.jsx`).
   - *How Proved:* Running `load_to_postgres.py` twice (`db_runs_count=1`, `172,893` metrics, zero duplicates), exact SQL-vs-TSV parity check, and live `/api/history` UI rendering.

### 2. Pipeline Diagram
```text
[generate_data.py] --(2M rows, 164.89 MB, seed=42)--> [HDFS: 11 x 16MB blocks, repl=2 on private-data-tier]
        |
        +--> [YARN Job 1: mapper.py -> combiner -> reducer.py] ----------> part-00000 (1,025 keys)
        +--> [YARN Job 2A -> 2B: session_*.py] --------------------------> part-sessions (170,598 keys)
        +--> [YARN Job 3: copurchase_mapper.py] -------------------------> part-copurchase (1,270 keys)
        |
        v
[scripts/load_to_postgres.py] --(idempotent upsert)--> [PostgreSQL 15 / Managed PaaS DBaaS (172,893 rows)]
        |
        v
[dashboard-api (:4000, Public+Private Bastion)] --> [React 19 SaaS Portal & RBAC Tabs]
```

### 3. Known Limitations
1. **Single NameNode (SPOF):** No Standby NameNode / ZooKeeper HA quorum.
2. **Shared single-host resources:** All DataNodes, NodeManagers, Postgres, and API containers share one host (`16` CPUs, `7.459 GiB` Docker RAM).
3. **Synthetic workload:** Deterministic 7-day dataset rather than real-time streaming ingestion (Kafka/Kinesis).
4. **Short observed SLA window:** Telemetry measures only the in-memory rolling window since container startup (`<= 3600 s`).
5. **Simulated cloud costs:** Derived from listed on-demand rates (`2026-12-01`) + local runtimes; excludes network egress and spot discounts.
6. **Optional external DBaaS:** Local private `postgres` runs by default; cross-cloud hybrid persistence uses an external `DATABASE_URL` (`?sslmode=require`).
