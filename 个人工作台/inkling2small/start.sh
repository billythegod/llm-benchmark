#!/bin/sh
# 个人工作台启动脚本
cd "$(dirname "$0")"
export PORT="${PORT:-8787}"
echo "个人工作台 → http://127.0.0.1:${PORT}"
exec node server.mjs
