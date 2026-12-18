# Skillnox AI k6 Stress Test Summary (`real_cloud_small`)

- **Target Base URL:** `http://127.0.0.1:5071`
- **Think Time Window:** `20s – 40s` per answer (`3` questions/session)
- **Total HTTP Requests:** `120` (`0.61 req/s`)
- **Peak Concurrent VUs:** `8`
- **Answers Acknowledged:** `44`
- **Scorecards Completed:** `12`
- **HTTP 429 Count / Rate:** `0` (`0.000%`)
- **Flow Error Rate:** `0.000%`
- **Scorecard Queue Poll Retries:** `0`

## Latency Percentiles (ms)

| Metric | Min | Median (p50) | p95 | p99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Answer Ack Latency (`ack_latency_ms`)** | 6.0 | 35.0 | 95.7 | 250.2 | 353.0 |
| **Login Latency (`login_latency_ms`)** | 38.0 | 43.0 | 425.3 | 1131.4 | 1308.0 |
| **Start Interview (`start_interview_latency_ms`)** | 22.0 | 43.5 | 299.3 | 770.2 | 888.0 |
| **Time to Scorecard After Last Answer (`e2e_time_to_scorecard_ms`)** | 1042.0 | 2047.5 | 2591.4 | 2591.9 | 2592.0 |
| **Full Session Duration (`full_interview_flow_ms`)** | 81623.0 | 91365.5 | 104272.6 | 105864.1 | 106262.0 |
