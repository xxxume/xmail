#!/usr/bin/env bash
# ============================================================
# xmail 安装脚本
# 引导输入对外端口、管理员初始密码、数据持久化目录，
# 然后构建镜像、启动容器，数据通过 volume 挂载持久化。
# 用法：chmod +x install.sh && ./install.sh
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IMAGE_NAME="xmail:latest"
CONTAINER_NAME="xmail"
INNER_PORT=8787

info() { printf '\033[36m[xmail]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[xmail]\033[0m %s\n' "$*" >&2; }
fail() {
  printf '\033[31m[xmail]\033[0m %s\n' "$*" >&2
  exit 1
}

# ---------- 环境检查 ----------
command -v docker >/dev/null 2>&1 || fail "未检测到 docker，请先安装 Docker 后重试。"
docker info >/dev/null 2>&1 || fail "Docker 守护进程未运行，请先启动 Docker。"

echo
echo "=============================================="
echo "              xmail 安装向导"
echo "=============================================="
echo "将引导你完成端口、管理员密码与数据目录设置，"
echo "随后自动构建镜像并启动容器。"
echo

# ---------- 对外端口 ----------
DEFAULT_PORT="${XMAIL_PORT:-8787}"
while true; do
  read -r -p "对外访问端口 [$DEFAULT_PORT]: " port_input || true
  PORT_VALUE="${port_input:-$DEFAULT_PORT}"
  if [[ "$PORT_VALUE" =~ ^[0-9]+$ ]] && ((PORT_VALUE >= 1 && PORT_VALUE <= 65535)); then
    break
  fi
  warn "端口必须是 1-65535 之间的数字，请重新输入。"
done

# ---------- 数据持久化目录 ----------
DEFAULT_DATA="${XMAIL_DATA_DIR:-$SCRIPT_DIR/xmail-data}"
read -r -p "数据持久化目录 [$DEFAULT_DATA]: " data_input || true
DATA_INPUT="${data_input:-$DEFAULT_DATA}"
mkdir -p "$DATA_INPUT" || fail "无法创建数据目录：$DATA_INPUT"
DATA_PATH="$(cd "$DATA_INPUT" && pwd)"
info "数据目录：$DATA_PATH"

# ---------- 管理员初始密码 ----------
ADMIN_PASS=""
if [[ -n "${XMAIL_ADMIN_PASSWORD:-}" ]]; then
  ADMIN_PASS="$XMAIL_ADMIN_PASSWORD"
  (( ${#ADMIN_PASS} >= 6 )) || fail "XMAIL_ADMIN_PASSWORD 至少需要 6 位。"
  info "已使用环境变量 XMAIL_ADMIN_PASSWORD 作为管理员初始密码。"
else
  ADMIN_PASS_CONFIRM=""
  while true; do
    read -r -s -p "管理员 admin 初始密码（至少 6 位）: " ADMIN_PASS || true
    echo
    if (( ${#ADMIN_PASS} < 6 )); then
      warn "密码至少需要 6 位，请重新输入。"
      continue
    fi
    read -r -s -p "请再次输入管理员密码: " ADMIN_PASS_CONFIRM || true
    echo
    if [[ "$ADMIN_PASS" != "$ADMIN_PASS_CONFIRM" ]]; then
      warn "两次输入的密码不一致，请重新输入。"
      continue
    fi
    break
  done
fi

# ---------- 处理已存在的容器 ----------
if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
  warn "检测到已存在的容器 “$CONTAINER_NAME”。"
  read -r -p "是否删除并按新配置重建容器？（数据目录不受影响）[y/N]: " rebuild || true
  case "${rebuild:-N}" in
    y | Y | yes | YES) docker rm -f "$CONTAINER_NAME" >/dev/null ;;
    *) fail "已取消安装。" ;;
  esac
fi

# ---------- 构建镜像 ----------
info "开始构建镜像 $IMAGE_NAME（首次构建可能需要几分钟）…"
docker build -t "$IMAGE_NAME" "$SCRIPT_DIR"

# ---------- 启动容器 ----------
info "启动容器 $CONTAINER_NAME …"
docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  -p "${PORT_VALUE}:${INNER_PORT}" \
  -v "${DATA_PATH}:/data" \
  -e NODE_ENV=production \
  -e ADMIN_PASSWORD="$ADMIN_PASS" \
  "$IMAGE_NAME" >/dev/null

# ---------- 等待服务就绪 ----------
if command -v curl >/dev/null 2>&1; then
  info "等待服务启动…"
  READY=0
  for _ in {1..30}; do
    if curl -fsS "http://127.0.0.1:${PORT_VALUE}/api/health" >/dev/null 2>&1; then
      READY=1
      break
    fi
    sleep 1
  done
  if [[ "$READY" -ne 1 ]]; then
    warn "服务在 30 秒内未就绪，请执行 docker logs $CONTAINER_NAME 查看日志。"
  fi
fi

echo
echo "=============================================="
echo "  xmail 已启动"
echo "  访问地址：http://<服务器IP>:${PORT_VALUE}"
echo "  管理员账号：admin"
echo "  管理员密码：安装时设置的初始密码"
echo "  数据目录：${DATA_PATH}"
echo "=============================================="
echo "提示："
echo "  - 首次登录后请到「设置 → 账户」修改管理员密码"
echo "  - 数据目录中包含数据库、附件、加密密钥 secret.key 与本地安全备份"
echo "  - 请务必备份 secret.key，否则已加密的密码将无法解密"
echo
echo "常用命令："
echo "  查看日志：docker logs -f $CONTAINER_NAME"
echo "  停止服务：docker stop $CONTAINER_NAME"
echo "  启动服务：docker start $CONTAINER_NAME"
echo "  重启服务：docker restart $CONTAINER_NAME"
echo
