# Cloud Computing Course Project - Viva Presentation Notes

## 1. Project Overview & Problem Statement

### Problem this project solves

This project turns a large record of online shopping activity into useful business decisions.

Raw clickstream data alone does not clearly answer questions such as:

- How many customers reach each stage of a purchase?
- Which products are profitable, popular, or poorly converting?
- Which category is strongest?
- Which customers are likely to return or stop buying?
- Which products are commonly purchased together?
- Can the system continue serving data after a server fails?

Our project processes this information using HDFS, YARN, Hadoop MapReduce, PostgreSQL/Supabase, Express, and React.

### Exact dataset

- File: `clickstream.csv`
- File size: `172,894,881` bytes, approximately `164.89` MiB
- Total events: `2,000,000`
- HDFS block count: `11`
- HDFS block size: `16 MB` (`16,777,216` bytes)
- HDFS replication factor: `2`
- Data period: `2026-11-23T00:00:00Z` to `2026-11-29T23:35:37Z`
- Dataset duration: `7` days
- Generator seed: `42`
- Dataset SHA-256: `8d16269131890b20c25d0010d0dee170e1b50dd5902af64197d0dfbe1d73a970`
- Normal sessions: `268,132`
- Bot sessions: `8,436`
- Total sessions: `276,568`
- Product catalog: `50` products, `P1001` through `P1050`
- Categories: Electronics, Fashion, Home, Sports, and Books
- Devices: Mobile, Desktop, and Tablet
- Locations: Mumbai, Delhi, Bangalore, Hyderabad, and Pune

### Dataset columns

Each row contains ten columns:

1. `event_id`
2. `user_id`
3. `session_id`
4. `timestamp`
5. `action`
6. `product_id`
7. `category`
8. `price`
9. `device`
10. `location`

The normal shopping funnel is:

**SEARCH -> VIEW -> ADD_TO_CART -> PURCHASE**

### End-to-end summary

1. `generate_data.py` creates the synthetic two-million-event CSV.
2. The CSV is uploaded to HDFS.
3. HDFS divides it into 11 blocks with two copies of each block.
4. YARN runs several Hadoop MapReduce jobs.
5. The jobs create event, session, RFM, bot, and co-purchase summaries.
6. Express reads the generated `part-*` files and exposes REST APIs.
7. React displays the business and infrastructure information.
8. `load_to_postgres.py` stores metrics and recommendations in PostgreSQL or Supabase.
9. JWT authentication separates Admin and Analyst access.

---

## 2. How Hadoop Works in Our Project (Storage & Processing)

### HDFS Storage

#### NameNode

The `namenode` container is the Hadoop master:

- Container name: `namenode`
- Private IP: `172.28.2.10`
- HDFS address: `hdfs://namenode:9000`
- Web UI: port `9870`
- Docker volume: `hadoop_namenode`
- Metadata directory: `/hadoop/dfs/name`

The NameNode stores the directory structure and remembers which DataNode holds each block. It does not hold the complete copy of all user data.

#### DataNodes

The DataNodes store the real block copies:

- `datanode1`: private IP `172.28.2.11`
- `datanode2`: private IP `172.28.2.12`
- `datanode3`: private IP `172.28.2.13`

The first two DataNodes start normally. `datanode3` is activated by the Docker `scale` profile.

Their Docker volumes are:

- `hadoop_datanode1`
- `hadoop_datanode2`
- `hadoop_datanode3`

Inside each container, data is stored below `/hadoop/dfs/data`.

#### Replication and fault tolerance

The CSV is stored with:

- 11 blocks
- 16 MB block size
- Replication factor 2

Every block therefore has two copies on separate DataNodes.

If `datanode2` stops:

- `datanode1` can continue serving the surviving copy.
- No block is lost.
- The NameNode marks the file as under-replicated until the missing replica is restored.

### YARN

YARN is the Hadoop resource manager.

- `resourcemanager`: private IP `172.28.2.20`
- `nodemanager`: private IP `172.28.2.21`
- `nodemanager2`: private IP `172.28.2.22`, enabled by the `scale` profile

YARN:

- Receives MapReduce jobs
- Creates processing containers
- Allocates CPU and memory
- Runs tasks close to the HDFS block locations
- Reports job progress and success or failure

### Job 1: Event-level metrics

Files:

- `mapper.py`
- `reducer.py`

`mapper.py` reads each CSV row and emits metric records such as:

- `FUNNEL SEARCH 1`
- `HOURLY 15 1`
- `PROD_VIEW P1036 1`
- `CAT_CART Fashion 1`
- `LOC_PURCHASE Mumbai 1`

The combiner locally runs `reducer.py` before shuffle and sort. This reduces network and intermediate key volume.

Exact verified results:

- 11 map tasks
- 1 reduce task
- Map input: `2,000,001` records, including the CSV header
- Pre-combiner map output: `16,109,491`
- Post-combiner output: `7,126`
- Final reduce output: `1,025`
- Final file: `part-00000`
- Final file size: `32,507` bytes
- Reduction in intermediate volume: approximately `99.96%`

`reducer.py` sums integer counts and decimal revenue values.

### Job 2A: Sessionizer

Files:

- `session_mapper.py`
- `session_reducer.py`

The mapper uses `session_id` as the grouping key. The reducer collects all events belonging to that session and calculates:

- Duration
- Funnel stages
- Revenue
- Carted categories
- Purchased categories
- Basket products
- User
- Device
- Location
- Bot status

A session is classified as a bot if:

- It has at least `20` events, and
- Its event rate is above `12` events per minute.

Exact verified results:

- Map output: `2,000,000`
- No combiner
- Reduce output: `276,568` session records
- Temporary HDFS location: `/ecommerce/out_sessions_raw`

### Job 2B: Session aggregation, bot filtering, and RFM

Files:

- `session_agg_mapper.py`
- `session_agg_reducer.py`

This job creates:

- Session funnel counts
- Valid human sessions
- Bot exclusions
- Buyer and non-buyer session quality
- Cart abandonment by category, device, and city
- Per-user session counts
- Per-user order counts
- Per-user revenue
- Most recent purchase day

Exact verified results:

- Mapper output: `3,663,831`
- Post-combiner output: `274,733`
- Final reduce output: `170,598`
- Final file: `part-sessions`
- Final file size: approximately `4.336 MB`

Important session results:

- Bot sessions excluded: `8,436`
- Bot events excluded: `262,031`
- Session SEARCH: `268,132`
- Session VIEW: `268,132`
- Session ADD_TO_CART: `164,258`
- Session PURCHASE: `77,615`
- Session conversion: `28.95%`
- Session cart abandonment: `52.75%`
- Buyer sessions: `77,615`
- Non-buyer sessions: `190,517`

### Job 3: Co-purchase pairs

Files:

- `copurchase_mapper.py`
- `reducer.py`

The mapper examines valid human baskets and emits:

- `PAIR` for every pair of products
- `PAIR_ITEM` for every product
- `PAIR_BASKETS TOTAL 1` for basket support

Exact verified results:

- Mapper output: `450,971`
- Post-combiner output: `2,487`
- Final reduce output: `1,270`
- Unique product pairs: `1,219`
- Valid baskets: `164,258`
- Final file: `part-copurchase`
- Final file size: `25,268` bytes

### Intermediate versus final output

| Hadoop job | Mapper output | Post-combiner output | Final output |
|---|---:|---:|---:|
| Event metrics | 16,109,491 | 7,126 | 1,025 |
| Sessionizer | 2,000,000 | No combiner | 276,568 |
| Session aggregation | 3,663,831 | 274,733 | 170,598 |
| Co-purchase | 450,971 | 2,487 | 1,270 |

### Runtime benchmark

The benchmark records average-scale results for three runs:

- `2DN+1NM`: `93.37` seconds
- `3DN+1NM`: `97.14` seconds
- `3DN+2NM`: `55.59` seconds

The `3DN+2NM` configuration is approximately `1.68` times faster than `2DN+1NM`.

---

## 3. Virtualization, Scaling & Networking Architecture

### Docker virtualization

Docker containers share the host operating system. They are separated using namespaces and cgroups.

The containers are lighter than full virtual machines because they do not need a separate guest operating system.

### Exact container resource limits

| Container | CPU limit | Memory limit | Memory reservation |
|---|---:|---:|---:|
| `namenode` | 1.5 CPUs | 640 MB | 256 MB |
| `datanode1` | 1.0 CPU | 512 MB | 256 MB |
| `datanode2` | 1.0 CPU | 512 MB | 256 MB |
| `datanode3` | 1.0 CPU | 512 MB | 256 MB |
| `resourcemanager` | 1.5 CPUs | 640 MB | 256 MB |
| `nodemanager` | 4.0 CPUs | 5 GB | 1.536 GB |
| `nodemanager2` | 2.0 CPUs | 2.560 GB | 512 MB |
| `postgres` | 0.5 CPU | 256 MB | 64 MB |
| `dashboard-api` | 1.0 CPU | 512 MB | 128 MB |

Docker volumes persist data:

- `hadoop_namenode`
- `hadoop_datanode1`
- `hadoop_datanode2`
- `hadoop_datanode3`
- `postgres_data`

### Elastic scaling

The Docker `scale` profile adds:

- `datanode3`
- `nodemanager2`

Scale-up command:

```powershell
.\scripts\scale_cluster.ps1
```

The script:

1. Runs `docker compose --profile scale up -d`.
2. Waits for three live DataNodes.
3. Runs the HDFS balancer.

Scale-down command:

```powershell
.\scripts\scale_down.ps1
```

The script:

1. Adds `datanode3` to `/etc/hadoop/dfs.exclude`.
2. Refreshes HDFS nodes.
3. Waits for decommissioning.
4. Stops `datanode3` and `nodemanager2`.
5. Clears the exclude file.

### Public and private networks

#### Public network

- Network: `public-tier`
- CIDR: `172.28.1.0/24`
- `dashboard-api` public IP: `172.28.1.10`

#### Private network

- Network: `private-data-tier`
- CIDR: `172.28.2.0/24`
- Internal network flag: `true`

Static private IP addresses:

| Container | Private IP |
|---|---|
| `namenode` | `172.28.2.10` |
| `datanode1` | `172.28.2.11` |
| `datanode2` | `172.28.2.12` |
| `datanode3` | `172.28.2.13` |
| `resourcemanager` | `172.28.2.20` |
| `nodemanager` | `172.28.2.21` |
| `nodemanager2` | `172.28.2.22` |
| `postgres` | `172.28.2.30` |
| `dashboard-api` | `172.28.2.40` |

### Hidden infrastructure ports

The normal Compose configuration does not publish:

- HDFS RPC port `9000`
- NameNode UI port `9870`
- YARN UI port `8088`
- PostgreSQL port `5432`

The debug override publishes loopback-only access:

- `127.0.0.1:9870`
- `127.0.0.1:8088`

This means external devices cannot directly browse or connect to Hadoop or PostgreSQL.

### Dual-homed gateway

`dashboard-api` belongs to both networks:

- Public IP: `172.28.1.10`
- Private IP: `172.28.2.40`
- Browser-facing port: `4000`

It therefore acts as a gateway:

- Browser users enter through port 4000.
- Express connects to private Hadoop services.
- Express connects to private PostgreSQL.
- Express may connect to public Supabase over the internet.

### nginx load balancing

This repository currently has no `nginx.conf`, nginx container, or nginx load-balancer configuration.

Port `4000` currently goes directly to the single `dashboard-api` container. YARN performs distributed compute scheduling, but there is no HTTP round-robin nginx load balancer in the present implementation.

---

## 4. Hybrid Cloud & Supabase PostgreSQL Integration

### Why this is Hybrid Cloud

The project mixes private and public cloud resources:

- Private Docker Hadoop = private infrastructure
- Supabase PostgreSQL = public managed DBaaS
- React and Express = SaaS-style browser portal

Heavy private batch processing stays in Hadoop. Persistent structured results are stored in Supabase.

### Database tables

#### `runs`

Stores one record per loaded Hadoop run:

- `run_id`
- `dataset_sha256`
- `rows`
- `elapsed_seconds`
- `source`
- `loaded_at`

#### `curated_metrics`

Stores Hadoop output metrics:

- `run_id`
- `metric_type`
- `key`
- `value`

Primary key:

**(`run_id`, `metric_type`, `key`)**

For the live run, `172,893` metric rows were loaded.

#### `recommendations`

Stores structured business recommendations:

- `id`
- `run_id`
- `rec_type`
- `priority`
- `target_entity`
- `title`
- `action_text`
- `expected_impact`
- `created_at`

Unique key:

**(`run_id`, `rec_type`, `title`)**

### ETL process

`load_to_postgres.py`:

1. Reads `.env`.
2. Reads `clickstream_manifest.json`.
3. Finds all `part-*` files.
4. Creates the database tables.
5. Creates a deterministic run ID.
6. Upserts the run record.
7. Upserts 172,893 curated metric values.
8. Generates structured recommendations.
9. Upserts the recommendations.
10. Prints a JSON summary.

The live run ID is:

`8d1626913189-4d45940c`

The loader uses `ON CONFLICT` upserts, so running it twice does not duplicate rows.

### Supabase recommendation flow

The Express `/api/recommendations` route:

1. Finds the latest run with recommendations.
2. Fetches all recommendation rows for that run.
3. Orders HIGH, MEDIUM, and LOW priorities.
4. Returns `source: "supabase-postgres"`.
5. Returns the `run_id` and loaded timestamp.

If Supabase is offline or the table does not exist:

- Express catches the database error.
- It creates local recommendations from Hadoop TSV files.
- It returns `source: "local-fallback"`.

This keeps the dashboard available even when the public database is unreachable.

---

## 5. IAM & Role-Based Access Control (Security)

### Login process

Login uses:

- `POST /api/login`
- Admin and Analyst credentials from `.env`
- Timing-safe credential comparison
- JWT bearer tokens
- Two-hour JWT expiration

After login, the browser stores in `sessionStorage`:

- JWT token
- Username
- Role

### Admin role

The Admin role can access:

- Cluster tab
- `/api/cluster`
- `/api/pipeline`
- `/api/history`

The Cluster tab is hidden from analysts in `Home.jsx`. It is also protected again on the backend.

### Analyst role

The Analyst role can access:

- Overview
- Product Intelligence
- Customers
- Time and Location
- Recommendations
- Categories

The Analyst can use normal analytics APIs but cannot access infrastructure-governance routes.

### Authentication outcomes

- Missing JWT: `401 Authentication required`
- Invalid or expired JWT: `401 Invalid or expired token`
- Analyst accessing an Admin route: `403 Forbidden`
- Admin accessing an Admin route: `200 OK`

Example:

```text
Analyst -> /api/cluster
403 Forbidden: requires role [admin]
```

### Why this demonstrates cloud governance

The system applies least privilege:

- Business users see business information.
- Cloud administrators see cluster information.
- Browser navigation is not the only protection.
- Express independently verifies every protected API request.

---

## 6. Frontend Dashboard Walkthrough (Every Tab)

The dashboard tabs appear in this order:

### Login page

- File: `src/pages/Login.jsx`
- Route: `/login`
- Page: 3D Hadoop-themed login screen and credential form
- API: `POST /api/login`
- Data source: server `.env` credentials and JWT
- Cloud concept: identity authentication and access control

### 1. Overview

- File: `src/pages/tabs/OverviewTab.jsx`
- Route: `/home/overview`
- Screen: valid sessions, event count, conversion rate, cart abandonment, peak hour, 24-hour traffic chart, and purchase funnel
- APIs: `/api/summary`, `/api/hourly`, `/api/funnel`
- Data source: Hadoop `part-*` MapReduce outputs
- Cloud concepts: batch aggregation, telemetry, and workload monitoring

### 2. Product Intelligence

- File: `src/pages/tabs/ProductIntelligenceTab.jsx`
- Route: `/home/product-intelligence`
- Screen: Pareto ABC cards, product quadrants, configurable product score, price bands, filters, scatter chart, and frequently bought together pairs
- APIs: `/api/insights/products`, `/api/insights/pairs`
- Data source: `part-00000` and `part-copurchase`
- Cloud concepts: distributed aggregation and configurable analytics

### 3. Customers

- File: `src/pages/tabs/CustomersTab.jsx`
- Route: `/home/customers`
- Screen: RFM segments, buyer session quality, non-buyer session quality, device gap chart, and abandonment tables
- API: `/api/insights/customers`
- Data source: `part-sessions`
- Cloud concepts: session analytics, RFM segmentation, and customer data aggregation

### 4. Time & Location

- File: `src/pages/tabs/TimeLocationTab.jsx`
- Route: `/home/time-location`
- Screen: bot exclusion, 2-standard-deviation anomaly chart, IST category and city peaks, best city categories, and top-product forecast
- APIs: `/api/insights/time-location`, `/api/insights/quality`
- Data source: HDFS MapReduce time, location, bot, and session metrics
- Cloud concepts: time-series monitoring, anomaly detection, and capacity planning

### 5. Recommendations

- File: `src/pages/tabs/RecommendationsTab.jsx`
- Route: `/home/recommendations`
- Screen: recommendation type, priority badge, target entity, title, action text, impact, run ID, and loaded timestamp
- API: `/api/recommendations`
- Data sources:
  - Live: Supabase PostgreSQL
  - Fallback: local Hadoop-derived rule generation
- Cloud concepts: hybrid cloud, DBaaS, decoupled frontend/backend, and resilient fallback

### 6. Categories

- File: `src/pages/tabs/CategoriesTab.jsx`
- Route: `/home/categories`
- Screen: category filter, grouped bar chart, sortable views/cart/purchase table, and conversion benchmarks
- API: `/api/categories`
- Data source: Hadoop category metrics
- Cloud concepts: partitioned aggregation and scalable reporting

### 7. Cluster

- File: `src/pages/tabs/ClusterTab.jsx`
- Route: `/home/cluster`
- Admin-only tab
- Screen: live/dead DataNodes, under-replicated blocks, missing blocks, configured storage, pipeline stages, 3D or isometric topology, and DataNode failure simulation
- API: `/api/cluster`
- Data source: live NameNode JMX with a simulated fallback
- Cloud concepts: fault tolerance, replication, high availability, observability, and YARN scheduling

### Supporting components

Reusable components include:

- `Hero.jsx`
- `ProtectedRoute.jsx`
- `SourceBadge.jsx`
- `TiltCard.jsx`
- `LoadingSkeleton.jsx`
- `ErrorState.jsx`
- `HeroScene3D.jsx`
- `ClusterScene3D.jsx`
- `IsometricCluster.jsx`
- `IsometricFunnel.jsx`
- `MetricTooltip.jsx`

### Legacy routes

Some older page files are not main tabs:

- `BehaviorTab.jsx`
- `FunnelTab.jsx`
- `TrafficTab.jsx`
- `ProductsTab.jsx`

Route behavior:

- `/home/behavior` opens the Behavior page
- `/home/products` redirects to Product Intelligence
- `/home/funnel` redirects to Overview
- `/home/traffic` redirects to Overview
- `/home/pipeline` redirects to Overview
- `/home/how-it-works` redirects to Overview
- Unknown routes redirect to Overview

---

## 7. 4-Member Team Work Distribution

### Member 1: Virtualization and Elastic Scaling

Concept: Docker virtualization, cgroups, containers, resources, scaling, and benchmark performance.

Files:

- `docker-compose.yml`
- `docker-compose.debug.yml`
- `Dockerfile.dashboard`
- `scripts/scale_cluster.ps1`
- `scripts/scale_down.ps1`
- `scripts/scale_cluster.sh`
- `scripts/scale_down.sh`
- `benchmark.ps1`
- `benchmark_results.csv`

Demo:

- Show Docker containers and resource limits.
- Start `datanode3` and `nodemanager2`.
- Explain cgroups and container isolation.
- Show runtime improvement from `93.37` to `55.59` seconds.
- Demonstrate the Cluster tab.

### Member 2: VPC Networking, Gateway, and Load Distribution

Concept: private/public networks, static IP addresses, bastion gateway, isolation, and HTTP exposure.

Files:

- `docker-compose.yml`
- `docker-compose.debug.yml`
- `Dockerfile.dashboard`
- `clickstream-ui/server/server.js`

Demo:

- Show `public-tier` `172.28.1.0/24`.
- Show internal `private-data-tier` `172.28.2.0/24`.
- Show `dashboard-api` at `172.28.1.10` and `172.28.2.40`.
- Show that ports `9000`, `9870`, `8088`, and `5432` are not public host ports.
- State clearly that the project does not currently use nginx.

### Member 3: Hadoop HDFS and MapReduce

Concept: distributed storage, replication, YARN, parallel processing, shuffle/sort, and fault tolerance.

Files:

- `generate_data.py`
- `mapper.py`
- `reducer.py`
- `session_mapper.py`
- `session_reducer.py`
- `session_agg_mapper.py`
- `session_agg_reducer.py`
- `copurchase_mapper.py`
- `parity_check.py`
- `benchmark.ps1`

Demo:

- Show the 2-million-row CSV.
- Explain 11 blocks and replication factor 2.
- Stop `datanode2` and show zero missing blocks.
- Explain the `16,109,491 -> 7,126 -> 1,025` result.
- Explain session and co-purchase processing.
- Use Overview, Product Intelligence, Customers, and Time & Location.

### Member 4: Supabase Hybrid Cloud and IAM Security

Concept: DBaaS, ETL, hybrid cloud, JWT, RBAC, and live recommendations.

Files:

- `database/schema.sql`
- `scripts/load_to_postgres.py`
- `.env`
- `clickstream-ui/server/server.js`
- `clickstream-ui/server/auth.js`
- `analytics/insights.py`
- `clickstream-ui/server/insights.js`
- `clickstream-ui/src/pages/RecommendationsTab.jsx`
- `clickstream-ui/src/services/api.js`
- `clickstream-ui/src/pages/Login.jsx`
- `clickstream-ui/src/pages/Home.jsx`

Demo:

- Run `load_to_postgres.py`.
- Show `runs`, `curated_metrics`, and `recommendations` in Supabase.
- Open the Recommendations tab and show the live Supabase badge.
- Show run ID `8d1626913189-4d45940c`.
- Login as Analyst and attempt `/api/cluster`.
- Demonstrate `403 Forbidden`.
- Login as Admin and open the Cluster tab.
- Explain the local fallback if Supabase is unavailable.
