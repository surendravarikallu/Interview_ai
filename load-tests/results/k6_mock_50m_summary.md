# Skillnox AI k6 Stress Test Summary (`mock_50m`)

- **Target Base URL:** `http://127.0.0.1:5071`
- **Think Time Window:** `20s – 40s` per answer (`4` questions/session)
- **Total HTTP Requests:** `126909` (`44.65 req/s`)
- **Peak Concurrent VUs:** `1000`
- **Answers Acknowledged:** `56404`
- **Scorecards Completed:** `14101`
- **HTTP 429 Count / Rate:** `0` (`0.000%`)
- **Flow Error Rate:** `0.000%`
- **Scorecard Queue Poll Retries:** `0`

## Latency Percentiles (ms)

| Metric | Min | Median (p50) | p95 | p99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Answer Ack Latency (`ack_latency_ms`)** | 0.0 | 4.0 | 10.0 | 18.0 | 164.0 |
| **Login Latency (`login_latency_ms`)** | 8.0 | 19.0 | 29.0 | 38.0 | 255.0 |
| **Start Interview (`start_interview_latency_ms`)** | 0.0 | 5.0 | 10.0 | 14.0 | 77.0 |
| **Time to Scorecard After Last Answer (`e2e_time_to_scorecard_ms`)** | 196.0 | 412.0 | 517.0 | 530.0 | 617.0 |
| **Full Session Duration (`full_interview_flow_ms`)** | 85553.0 | 120900.0 | 139900.0 | 146274.0 | 158919.0 |
