#!/usr/bin/env bash
# 个人工作台启动脚本：自动选择空闲端口，并打开浏览器
set -euo pipefail
cd "$(dirname "$0")"

PORT="${1:-4321}"

# 若默认端口被占用，自动向后找一个空闲端口
if ! node -e "
const net=require('net');const s=net.createServer();
s.once('error',()=>process.exit(1));s.once('listening',()=>s.close(()=>process.exit(0)));
s.listen($PORT,'127.0.0.1');
" 2>/dev/null; then
  echo "端口 $PORT 被占用，正在寻找空闲端口…"
  for p in $(seq $((PORT+1)) $((PORT+30))); do
    if ! node -e "
const net=require('net');const s=net.createServer();
s.once('error',()=>process.exit(1));s.once('listening',()=>s.close(()=>process.exit(0)));
s.listen($p,'127.0.0.1');
" 2>/dev/null; then
      PORT=$p
      break
    fi
  done
fi

URL="http://127.0.0.1:$PORT"
echo "启动个人工作台 → $URL"

# 延迟打开浏览器
( sleep 0.7
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"
  fi ) &

exec node server/index.js --port="$PORT"