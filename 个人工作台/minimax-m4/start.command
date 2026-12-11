#!/bin/bash
# 双击启动个人工作台（macOS）。
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "没有找到 Node.js，请先安装 Node.js 24 或更高版本：https://nodejs.org"
  read -r -p "按回车键关闭…"
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "首次运行，正在安装依赖…"
  npm install || { read -r -p "安装失败，按回车键关闭…"; exit 1; }
fi

if [ ! -f dist/index.html ]; then
  echo "正在构建前端…"
  npm run build || { read -r -p "构建失败，按回车键关闭…"; exit 1; }
fi

exec npm start
