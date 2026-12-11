#!/bin/zsh
# 双击启动个人工作台：启动本地服务并打开浏览器
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js，请先安装 Node.js 18 或更高版本：https://nodejs.org"
  echo "按回车键关闭。"; read -r _; exit 1
fi
PORT="${PORT:-4173}"
echo "正在启动工作台（端口 $PORT）… 关闭此窗口即停止服务。"
(sleep 1; open "http://127.0.0.1:$PORT") &
PORT="$PORT" exec node server.js
