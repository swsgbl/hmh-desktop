#!/bin/sh
# hmh-kernel-start.sh —— 在深开鸿虚拟机 / 开发机上手动(或由 hdcd shell)启动 hmh 内核 web 服务。
#
# 背景(LOC-6, 2026-12-09): 这台深开鸿虚拟机的根文件系统只读, init 配置全在系统分区, 应用进程跑在
# 沙箱里看不到 /data/local/home —— 不改系统分区就没有「开机自启」或「应用拉起内核」的途径(见
# apps/ohos/docs/LOCAL-AUTOSTART.md)。重启后内核需要用 root shell 跑一次本脚本:
#
#   sh /data/local/home/hmh-kernel-start.sh
#
# 它等价于监督者 2026-12-09 17:10 手工起的命令:
#   cd /data/local/home && HOME=/data/local/home /data/local/home/.local/bin/hmh web start --port=7788 --exposure=lan
#
# 行为:
#   - 已在线(/api/state 返回 200) → 不重复起, 打印「already running」并退出 0
#   - 不在线 → 以 root 用 setsid 起 hmh web start(后台常驻, 父进程为 1), 轮询 /api/state 直到返回 200
#   - 日志: /data/local/home/hmh-kernel-start.log(追加; 新文件, 不在内核的 HMH_HOME 里, 不改任何已有文件)
#   - 只读探测 /api/state 的 daemonVersion / model 字段, 不读、不打印 config.json(里面有用户密钥)
#
# 退出码: 0 = 内核在线; 1 = 起不来或超时
# 权限: 需要 root(hdc shell 即可); 普通应用进程跑不了(沙箱里没有这些路径)
set -u

HOME_ROOT=/data/local/home
HMH=$HOME_ROOT/.local/bin/hmh
PORT=7788
LOG=$HOME_ROOT/hmh-kernel-start.log
WAIT_SECS=${WAIT_SECS:-60}
NODE=/data/local/home/.ohos/node/bin/node.bin

log() { echo "[hmh-kernel-start] $*"; echo "$(date '+%F %T') $*" >> "$LOG"; }

# 可用性自检: 三样东西缺一不可
[ -x "$HMH" ] || { log "ERROR: $HMH not executable"; exit 1; }
[ -x "$NODE" ] || { log "ERROR: $NODE not executable"; exit 1; }
[ -d "$HOME_ROOT/.local/hmharness/node_modules/@hmharness" ] || { log "ERROR: kernel package missing under $HOME_ROOT/.local/hmharness"; exit 1; }

# 端口是否在 LISTEN: 直接查 /proc/net/tcp 的本地地址列(00000000:1E6C = 0.0.0.0:7788)。
# 不用 netstat: 本机 toybox `netstat -ano` 的端口列与实际不一致(实测 7788 在 /proc/net/tcp 里 LISTEN,
# netstat 输出里却没有 7788 这一行), 用它判断会误判成「未在线」。
# 7788 = 0x1E6C
listening() {
  grep -q -i "^ *[0-9]*: 00000000:1E6C 00000000:0000 0A" /proc/net/tcp 2>/dev/null
}

# 已在线?(只取状态码与 daemonVersion; 不碰 config)
state_probe() {
  "$NODE" --jitless -e '
const http=require("http");
const r=http.get({host:"127.0.0.1",port:'"$PORT"',path:"/api/state",timeout:3000},res=>{
  let b="";res.on("data",d=>d&&(b+=d));res.on("end",()=>{
    try{const j=JSON.parse(b);console.log(res.statusCode+" daemonVersion="+(j.daemonVersion||"")+" model="+((j.model&&j.model.id)||(j.model&&(j.model.name||j.model))||""));}
    catch(e){console.log(res.statusCode+" parse-fail");}
  });
});
r.on("error",e=>console.log("ERR "+e.code));
r.on("timeout",()=>{r.destroy();console.log("ERR timeout")});
' 2>/dev/null
}

p=$(state_probe)
case "$p" in
  200*) log "already running on :$PORT ($p)"; echo "probe: $p"; exit 0 ;;
esac
if listening; then
  log "port $PORT is LISTENING but /api/state did not answer 200 (got: $p) — not starting a second instance; check $LOG"
  exit 1
fi

log "starting: $HMH web start --port=$PORT --exposure=lan (HOME=$HOME_ROOT)"
cd "$HOME_ROOT" || { log "ERROR: cd $HOME_ROOT failed"; exit 1; }
export HOME="$HOME_ROOT"
# hmh web start 对已在线的端口是幂等的(实测 rc=0 且不起第二个进程); 这里已确认不在线才起。
# 用 setsid 脱离终端, 防止 hdc shell 退出时把内核带走(监督者 17:10 手工起的那个父进程就是 1)。
setsid "$HMH" web start --port="$PORT" --exposure=lan >> "$LOG" 2>&1 &
START_PID=$!
log "hmh web start launched (setsid pid=$START_PID)"

# 等就绪(内核启动需要数秒; jitless 下更慢)
i=0
while [ "$i" -lt "$WAIT_SECS" ]; do
  p=$(state_probe)
  case "$p" in
    200*) log "READY after ${i}s: $p"; echo "probe: $p"; exit 0 ;;
  esac
  sleep 1
  i=$((i + 1))
done
log "ERROR: not ready after ${WAIT_SECS}s (last probe: $p)"
exit 1
