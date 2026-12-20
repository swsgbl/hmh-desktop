# 深开鸿虚拟机 / 开发机:重启后让 hmh 内核起来(LOCAL-AUTOSTART)

写给手里只有一台深开鸿(OpenHarmony)电脑的人。2026-12-09 在深开鸿虚拟机里实测,证据在 `evidence/ohos/v7/loc6-autostart.txt`。

## 0. 先说结论

**这台系统上,不改系统分区就做不到「开机自启」或「应用自己拉起内核」。** 本文档给出的是目前能做到的最稳做法:一条命令起内核,幂等、带就绪探测。重启后跑一次(在虚拟机里用 root shell,或从宿主机经 hdc —— 见第 7 节):

```sh
sh /data/local/home/hmh-kernel-start.sh
```

实测几秒就 `READY`。重启后系统会停在登录界面,要先点「登录」进桌面;之后点开应用就能用(应用自己会重连)。下面解释为什么做不到自动、以及想做的话有哪些路、各自的代价。

## 1. 为什么做不到「应用自己拉起内核」

HMH Desktop 应用(`com.hmh.desktop.ohos`)启动后如果连不上本机内核(`http://127.0.0.1:7788`),最自然的想法是让应用把内核拉起来 —— 和 Windows 版「桌面应用自己监管运行时」一样。在这台系统上不行,原因是**沙箱**:

- 应用进程以自己的 uid(本机 20020061)运行,没有任何 capability,SELinux 域是 `debug_hap`。
- 它跑在独立的 mount namespace 里,根目录是 `/sandbox/100/com.hmh.desktop.ohos`(一个 tmpfs),不是真实的 `/`。
- 这个沙箱里**没有 `/data/local/home`**:`node.bin`、内核(`~/.local/hmharness`)、配置(`~/.hmharness`)都看不见。沙箱只挂进了应用自己的 `/data/storage/el2/base` 等目录和只读的 `/system`。

所以哪怕给应用加一个 native `.so` 去执行 `node.bin`,它也**找不到这个文件**。应用的 ArkTS / native 子进程(`childProcessManager`)只能在同一个沙箱里跑应用自己的代码,同样出不去。

把整套 node + 内核复制进应用沙箱以应用 uid 跑,技术上可以,但那个内核读不到 root 的 `~/.hmharness/config.json`(0600),没有密钥、没有会话历史,等于另一个空内核,还会和真内核争 7788 端口 —— 不采用。

## 2. 为什么做不到「开机自启」

- 根文件系统只读(`/` 是 ext4 ro);init 的 196 个 `.cfg` 全在 `/system/etc/init`、`/vendor/etc/init`、`/chipset/etc/init`。`init` 不会加载 `/data` 下的任何配置,也没有任何 job 会执行 `/data` 下的命令。要加开机服务就得改系统分区 —— **明令不做**。
- SDK 里有 `@ohos.app.ability.autoStartupManager`(API 21),但它只有一个只读的 `getAutoStartupStatusForSelf()`:开关要用户在系统设置里打开。**这台系统的设置里没有这个开关**(设置、启动器、kaihong 定制应用的 hap 里都搜不到自启动相关字样;`auto_startup_service` 只有空数据库目录、无人调用)。
- `COMMON_EVENT_BOOT_COMPLETED` 只允许系统应用订阅,普通应用的调试签名过不了 ACL;而且就算订阅到,也只是把应用拉起来,回到第 1 节的问题。
- 这台机器没有 telnetd / sshd;唯一能执行命令的开机服务是 hdcd(调试守护)。人可以从宿主机经 hdc 手动跑一次脚本(第 7 节就是这么做的),但**靠它做「自动」不采用**:要么得宿主机上另起定时任务盯着设备(依赖宿主机,不是设备自身能力),要么得让应用借它拿到 root shell —— 后者是安全漏洞不是方案,真机上也没有。

候选途径的完整对照表(权限 / 可行性 / Enforcing 真机 / 风险)见证据文件第 1 节。

## 3. 现状机制(应用侧已有什么)

- 应用 `Bootstrap.ets bootstrapAfterPrefs`:启动时探测内核,连不上就指数退避重连 10 次(2s、4s、…、最长 30s,共约 2 分钟)。**内核在这 2 分钟内起来,应用就能自己连上**,不用重新打开。
- 应用向导的「安装」页给的也是一行终端命令(`Wizard.ets` 的 `PC_CMD`),前提同样是用户有一个 root shell。
- 超过 2 分钟才起内核的,重新打开应用(或 `aa force-stop` 后 `aa start`)即可。

## 4. 一次性安装

前提:能以 root 进入 shell(hdc shell 即可;本机 hdc shell 就是 root)。

```sh
# 在仓库工作区里(虚拟机里是 /data/local/home/build/hmh-desktop)
sh -n apps/ohos/scripts/hmh-kernel-start.sh            # 语法检查 → 无输出即 OK
cp apps/ohos/scripts/hmh-kernel-start.sh /data/local/home/hmh-kernel-start.sh
chmod 755 /data/local/home/hmh-kernel-start.sh
sh /data/local/home/hmh-kernel-start.sh                 # 内核在线时:already running, EXIT=0
```

装好后 `/data/local/home` 下只多两个文件:脚本本身和它的日志 `hmh-kernel-start.log`。不碰 `.local/hmharness`(内核)和 `.hmharness`(配置)里的任何已有文件。

脚本做什么:

1. 自检 `hmh` 启动器、`node.bin`、内核包三样是否在位。
2. 探测 `GET 127.0.0.1:7788/api/state`:返回 200 → 打印 `already running`,退出 0(**幂等**,不会起第二个)。
3. 不在线 → `cd /data/local/home`、`HOME=/data/local/home`,`setsid hmh web start --port=7788 --exposure=lan`(脱离终端,父进程为 1,hdc shell 退出也不会把内核带走),然后每秒探测一次直到 200(默认最多 60 秒,`WAIT_SECS=` 可改)。
4. 只读 `/api/state` 的 `daemonVersion` / `model` 两个字段,不读、不打印 `config.json`。

## 5. 怎么确认

```sh
ps -ef | grep 'main.js web' | grep -v grep        # 有进程, 第 3 列(父进程)是 1
tail -n 5 /data/local/home/hmh-kernel-start.log   # starting / READY 或 already running
# 没有 curl 时用 node 探(本机 node 必须 --jitless)
/data/local/home/.ohos/node/bin/node.bin --jitless -e 'const h=require("http");h.get("http://127.0.0.1:7788/api/state",s=>{let b="";s.on("data",d=>b+=d);s.on("end",()=>console.log(s.statusCode,b.slice(0,120)))}).on("error",e=>console.log("ERR",e.code))'
```

再冷启动应用看是否连上:`aa force-stop com.hmh.desktop.ohos; aa start -a EntryAbility -b com.hmh.desktop.ohos`,界面「● 已连接」,`hilog | grep "bootstrap: runtime reachable"` 有输出。

**不要用 `netstat -ano | grep 7788` 判断端口**:本机 toybox 的 `netstat` 端口列与实际不符(7788 在 `/proc/net/tcp` 里是 LISTEN,`netstat` 里却没有这一行),脚本第一版就是因此误判过。要看端口用 `grep -i ":1E6C" /proc/net/tcp`(7788 = 0x1E6C,状态 0A = LISTEN)。

## 6. 怎么卸载

```sh
hmh web stop                                       # 先停内核(会断掉正在跑的 hmh 会话)
rm -f /data/local/home/hmh-kernel-start.sh /data/local/home/hmh-kernel-start.log
```

脚本没有改任何系统文件、没有写任何配置,删掉这两个文件就是干净卸载。

## 7. 重启后的完整流程(用户视角)

**开机后内核不在,这是预期的**(这台系统没有任何机制自启它)。2026-12-09 晚真重启一次实测的流程:

1. 开机。约 30 秒后就能从宿主机连上:`hdc tconn <虚拟机IP>:10178`(hdcd 是系统服务,开机自起;重启后 IP 不变)。
2. **重启后系统停在登录界面**(用户名 + 「登录」按钮)。要先点「登录」进桌面,否则应用打不开:锁屏状态下 `aa start` 报 `10106102`(开发者模式下不能自动解锁)。
3. 跑脚本:`sh /data/local/home/hmh-kernel-start.sh`。实测**重启后 4 秒**就 `READY`(不重启、只停再起时是 9 秒),退出 0。
4. 点开 HMH Desktop,应用自动连上:冷启动后约 100 毫秒 hilog 就有 `bootstrap: runtime reachable (try 1)`,界面「● 已连接」。

完整命令:

```sh
sh /data/local/home/hmh-kernel-start.sh      # → READY after 4s: 200 daemonVersion=… model=…   EXIT=0
aa start -a EntryAbility -b com.hmh.desktop.ohos
```

跑完脚本可以再跑一次确认幂等:输出 `already running`,退出 0,pid 不变。

### 在虚拟机上从宿主机做

不需要进虚拟机的终端,宿主机一条命令就行(效果和在 hdc shell 里跑完全一样):

```sh
hdc tconn <虚拟机IP>:10178
hdc shell "sh /data/local/home/hmh-kernel-start.sh"
```

实测开机 37 秒时核对过:没有任何 node 内核进程、7788 无监听、`/api/state` 连接被拒;hdcd 已自起(pid 1756),脚本和装好的应用都还在(重启不会丢)。接着从宿主机跑上面那条命令 → `READY after 4s`,退出 0,新内核父进程为 1,`/api/state` 200、工作区仍是原来的。

### 不重启,只把内核停再起

`hmh web stop` 会连后台进化守护一起停,`ps` 里没有内核进程、7788 无监听、`/api/state` 连接被拒。这时跑脚本 → `READY after 9s`,退出 0,新 pid 父进程为 1,hdc 会话结束后内核仍在。再冷启动应用,当次就连上。

## 8. 真机(Enforcing)下的差异

- 本文所有实测都在 SELinux **Permissive** 的虚拟机上做。真机 **Enforcing** 时:
  - 应用沙箱限制只会更严,第 1、2 节「做不到」的结论不变。
  - hdcd 在正式签名 / 用户机上通常不可用,第 7 节第 1 步要换成别的 root 通道(开发板串口、adb 类调试口等),视板子而定。
  - 真机 ABI 是 arm64,`node.bin` 要换 arm64 版;脚本是纯 sh,不用改。
- **依赖 root / 调试签名的部分,仅开发机适用**:root shell 起内核、hdcd 连接都是开发手段,不是面向最终用户的交付形态。

## 9. 如果将来一定要「自动」,可选的方向(都要用户拍板)

| 方向 | 要动什么 | 代价 / 风险 |
|---|---|---|
| 系统镜像加 init 服务 | 定制 `/system/etc/init/*.cfg`(或 `/data` 下的 cfg,若 init 支持) | 要重打系统镜像、解 bl 锁;每次系统升级要重做 |
| 系统设置提供「应用自启动」开关 | 需系统侧实现(`auto_startup_service` 已有骨架) | 要系统厂商做;应用还得能拉起内核 → 仍受沙箱限制,解决不了 |
| 内核以系统服务身份运行 | 镜像内置 node + 内核,init 起服务 | 同第一行;内核配置路径、权限要重新设计 |
| 宿主机经 hdc 拉起 | 只动宿主机,设备上不改任何系统文件 | 这是现在虚拟机 / 开发机上实际在用的做法(见第 7 节「在虚拟机上从宿主机做」);前提是有宿主机、且 hdcd 可连,所以只适用于开发机 |

前三条都要改系统镜像或要系统厂商来做,不是「不改系统分区」能完成的,本文档没有实现,列为「待用户定」。最后一条不动系统,已经是第 7 节的日常做法。
