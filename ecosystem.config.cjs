module.exports = {
  apps: [
    {
      name: 'skillnoxai-prod',
      script: 'dist/index.cjs',
      instances: 4,
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        PORT: 5070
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
        PYTHON_AI_WORKERS: 1
      },
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      restart_delay: 4000,
      min_uptime: '5s',
      kill_timeout: 3000,
      watch: false,
      max_memory_restart: '2G'
    }
  ]
};
