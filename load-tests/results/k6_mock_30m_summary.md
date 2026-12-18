# Skillnox AI k6 Stress Test Summary (`mock_30m`)

- **Target Base URL:** `http://127.0.0.1:5071`
- **Think Time Window:** `20s – 40s` per answer (`4` questions/session)
- **Total HTTP Requests:** `70497` (`38.52 req/s`)
- **Peak Concurrent VUs:** `1000`
- **Answers Acknowledged:** `11787`
- **Scorecards Completed:** `1833`
- **HTTP 429 Count / Rate:** `0` (`0.000%`)
- **Flow Error Rate:** `95.390%`
- **Scorecard Queue Poll Retries:** `3404`

## Latency Percentiles (ms)

| Metric | Min | Median (p50) | p95 | p99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Answer Ack Latency (`ack_latency_ms`)** | 0.0 | 8492.0 | 21844.1 | 34578.6 | 60737.0 |
| **Login Latency (`login_latency_ms`)** | 0.0 | 668.0 | 16766.0 | 48224.0 | 61173.0 |
| **Start Interview (`start_interview_latency_ms`)** | 7.0 | 10186.0 | 41460.1 | 60464.1 | 90176.0 |
| **Time to Scorecard After Last Answer (`e2e_time_to_scorecard_ms`)** | 415.0 | 20732.0 | 169092.4 | 210512.1 | 221516.0 |
| **Full Session Duration (`full_interview_flow_ms`)** | 93885.0 | 175797.0 | 424196.0 | 464421.9 | 489879.0 |
