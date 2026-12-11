#!/bin/bash
# 双击此文件即可启动工作台。关闭这个终端窗口即可停止服务，数据不会丢失。

cd "$(dirname "$0")" || exit 1
if [ -x /usr/libexec/path_helper ]; then
  eval "$(/usr/libexec/path_helper -s)"
fi

PORT="${PORT:-3939}"
URL="http://127.0.0.1:${PORT}"

if ! command -v node >/dev/null 2>&1; then
  echo "没有找到 Node.js。请先安装 Node.js 22.13 或更高版本（https://nodejs.org），然后再双击本文件。"
  read -r -n 1 -s -p "按任意键关闭窗口……"
  echo
  exit 1
fi

if curl -fs "${URL}/api/health" >/dev/null 2>&1; then
  echo "工作台已经在运行，正在打开浏览器。"
  open "${URL}"
  exit 0
fi

# Open the browser once the server has had a moment to start.
( sleep 1.5 && open "${URL}" ) &

node --disable-warning=ExperimentalWarning src/main.js
status=$?

if [ "$status" -ne 0 ]; then
  echo
  echo "工作台没有正常启动（退出码 ${status}）。请查看上面的错误信息。"
  read -r -n 1 -s -p "按任意键关闭窗口……"
  echo
fi
exit "$status"
