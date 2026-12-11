#!/bin/bash
# 「案头」启动器：在 macOS 上双击这个文件即可。
# 会打开一个终端窗口运行本地服务并自动打开浏览器；关掉这个终端窗口（或按 Control + C）就停止。
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "没有找到 Node.js。请先安装 Node.js（18 或更高版本）：https://nodejs.org/"
  echo "安装好以后重新双击本文件即可。"
  read -r -p "按回车键关闭…"
  exit 1
fi

exec node server/main.js "$@"
