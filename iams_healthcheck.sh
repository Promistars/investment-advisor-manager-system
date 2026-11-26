#!/bin/bash
# 每天 00:00、06:00、12:00、18:00 探活：服务异常时通过 systemd 拉起

ROOT="$(cd "$(dirname "$0")" && pwd)"
LOG="$ROOT/iams_healthcheck.log"
PORT="${IAMS_PORT:-29996}"
WEB_URL="http://127.0.0.1:${PORT}/IAMS/api/health"
WEB_TIMEOUT=8

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"
}

web_ok() {
    local i
    for i in 1 2 3; do
        if curl -sf --connect-timeout "$WEB_TIMEOUT" --max-time "$WEB_TIMEOUT" \
            "$WEB_URL" >/dev/null 2>&1; then
            return 0
        fi
        sleep 3
    done
    return 1
}

fetch_ok() {
    python3 "$ROOT/scripts/fetch_supervisorctl.py" status >/dev/null 2>&1 \
        || systemctl --user is-active --quiet iams-fetch.service
}

recover_web() {
    log "IAMS 探活失败，重新部署: systemctl --user restart iams-web.service"
    systemctl --user restart iams-web.service

    # 服务启动脚本会重新构建 IAMS 前端，最多等待 90 秒。
    local i
    for i in $(seq 1 18); do
        if curl -sf --connect-timeout "$WEB_TIMEOUT" --max-time "$WEB_TIMEOUT" "$WEB_URL" >/dev/null; then
            log "IAMS Web 已恢复"
            return 0
        fi
        sleep 5
    done
    log "重新部署后仍未恢复，请检查: systemctl --user status iams-web.service"
    return 1
}

recover_fetch() {
    log "Fetch 探活失败，恢复自动抓取服务"
    python3 "$ROOT/scripts/fetch_supervisorctl.py" restart \
        || systemctl --user restart iams-fetch.service
}

if web_ok; then
    log "Web OK ($WEB_URL)"
else
    recover_web
fi

if fetch_ok; then
    log "Fetch OK (iams-fetch.service active)"
else
    recover_fetch
fi
