module.exports = {
  apps: [
    {
      name: 'skillnoxai-prod',
      script: 'dist/index.cjs',
      instances: 4,
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        PORT: 5070,
        DB_POOL_MAX: '12',
        REDIS_URL: 'redis://127.0.0.1:6382',
        REDIS_KEY_PREFIX: 'skillnoxai:',
        LOGIN_RATE_LIMIT_PER_IP: '800',
        CAREER_OPS_MAX_BROWSER_CONCURRENCY: '2',
        PYTHON_AI_STANDBY_URL: 'http://127.0.0.1:8061'
      },
      autorestart: true,
      restart_delay: 2000,
      min_uptime: '5s',
      wait_ready: true,
      listen_timeout: 15000,
      kill_timeout: 12000,
      shutdown_with_message: true,
      watch: false,
      max_memory_restart: '1G'
    },
    {
      name: 'skillnox-ai-engine',
      script: 'services/api_service.py',
      cwd: './python-ai',
      interpreter: 'python',
      env: {
        NODE_ENV: 'production',
        PYTHON_AI_PORT: 8060,
        PYTHON_AI_WORKERS: 1,
        CLOUD_LLM_CONCURRENCY: 150,
        REDIS_URL: 'redis://127.0.0.1:6382',
        REDIS_KEY_PREFIX: 'skillnoxai:'
      },
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      restart_delay: 4000,
      min_uptime: '5s',
      kill_timeout: 5000,
      watch: false,
      max_memory_restart: '2G'
    },
    {
      name: 'skillnox-ai-engine-standby',
      script: 'services/api_service.py',
      cwd: './python-ai',
      interpreter: 'python',
      env: {
        NODE_ENV: 'production',
        PYTHON_AI_PORT: 8061,
        PYTHON_AI_WORKERS: 1,
        CLOUD_LLM_CONCURRENCY: 150,
        REDIS_URL: 'redis://127.0.0.1:6382',
        REDIS_KEY_PREFIX: 'skillnoxai:'
      },
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      restart_delay: 4000,
      min_uptime: '5s',
      kill_timeout: 5000,
      watch: false,
      max_memory_restart: '2G'
    }
  ]
};
