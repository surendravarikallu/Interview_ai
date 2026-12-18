# Skillnox AI k6 Stress Test Summary (`mock_45m`)

- **Target Base URL:** `http://127.0.0.1:5071`
- **Think Time Window:** `20s – 40s` per answer (`4` questions/session)
- **Total HTTP Requests:** `119177` (`43.66 req/s`)
- **Peak Concurrent VUs:** `1000`
- **Answers Acknowledged:** `52007`
- **Scorecards Completed:** `12535`
- **HTTP 429 Count / Rate:** `0` (`0.000%`)
- **Flow Error Rate:** `2.170%`
- **Scorecard Queue Poll Retries:** `133`

## Latency Percentiles (ms)

| Metric | Min | Median (p50) | p95 | p99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Answer Ack Latency (`ack_latency_ms`)** | 3.0 | 31.0 | 775.0 | 2933.2 | 15490.0 |
| **Login Latency (`login_latency_ms`)** | 13.0 | 47.0 | 111.0 | 609.2 | 10013.0 |
| **Start Interview (`start_interview_latency_ms`)** | 4.0 | 18.0 | 64.0 | 1332.4 | 4241.0 |
| **Time to Scorecard After Last Answer (`e2e_time_to_scorecard_ms`)** | 14.0 | 435.0 | 1129.3 | 3753.6 | 16491.0 |
| **Full Session Duration (`full_interview_flow_ms`)** | 84952.0 | 121850.0 | 141361.2 | 148666.0 | 161563.0 |
