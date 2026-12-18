# Skillnox AI k6 Stress Test Summary (`smoke`)

- **Target Base URL:** `http://127.0.0.1:5071`
- **Think Time Window:** `2s – 4s` per answer (`3` questions/session)
- **Total HTTP Requests:** `200` (`3.18 req/s`)
- **Peak Concurrent VUs:** `5`
- **Answers Acknowledged:** `75`
- **Scorecards Completed:** `25`
- **HTTP 429 Count / Rate:** `0` (`0.000%`)
- **Flow Error Rate:** `0.000%`
- **Scorecard Queue Poll Retries:** `0`

## Latency Percentiles (ms)

| Metric | Min | Median (p50) | p95 | p99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Answer Ack Latency (`ack_latency_ms`)** | 2.0 | 6.0 | 112.4 | 155.6 | 240.0 |
| **Login Latency (`login_latency_ms`)** | 34.0 | 52.0 | 295.6 | 971.4 | 1173.0 |
| **Start Interview (`start_interview_latency_ms`)** | 8.0 | 17.0 | 66.8 | 117.1 | 132.0 |
| **Time to Scorecard After Last Answer (`e2e_time_to_scorecard_ms`)** | 281.0 | 433.0 | 587.6 | 630.8 | 643.0 |
| **Full Session Duration (`full_interview_flow_ms`)** | 8138.0 | 10114.0 | 11808.0 | 12032.6 | 12083.0 |
