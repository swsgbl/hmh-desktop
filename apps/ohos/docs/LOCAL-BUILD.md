# 在深开鸿电脑上本地开发 HMH Desktop(构建 / 签名 / 安装 / 启动)

写给手里只有一台深开鸿(OpenHarmony)电脑、没有 DevEco Studio 和 Windows 宿主机的人。下面每一条命令都在深开鸿虚拟机里实际跑通(2026-12-09),证据在 `evidence/ohos/v7/loc4-build-in-vm.log` 与 `loc4-build-in-vm.txt`。

## 0. 一句话

```sh
sh apps/ohos/scripts/vm-build.sh        # 在仓库根目录执行:构建 → 打包 → 签名 → 安装 → 启动,约 35 秒
```

它不改仓库里宿主机在用的任何文件:把 `apps/ohos` 拷到 `/data/local/tmp/hmh-vm-build/proj`,在副本里把 SDK 版本改成 23,再用本机工具链编译、打包、签名。

## 1. 前置条件

- 深开鸿 / OpenHarmony 设备或虚拟机,能以 root 执行 shell(本文路径按 `/data/local/home` 写)。
- 本机工具链,解包在 `/data/local/home` 下:
  - `env.sh`:source 后得到 `node`(v24,必须 `--jitless`,已由 `NODE_OPTIONS` 注入)、`hvigorw`、`ohpm`、`OHOS_BASE_SDK_HOME`、`API_LEVEL` 等。
  - `~/.ohos/sdk/23`:SDK(ets / js / native / toolchains / previewer 五个组件,`oh-uni-package.json` 里 apiVersion=23)。
  - `~/.ohos/hvigor`:hvigor 6.20.0(含 hvigor-ohos-plugin);`~/.ohos/ohpm`:ohpm 5.3.2。
  - `~/.local/bin/hvigorw`、`ohpm`、`hap-sign-tool`、`pack_hap`、`es2abc`、`restool`;系统自带 `/bin/ohos_packing_tool`(C++ 打包工具)。
  - `~/.ohos/signature/`:调试签名材料 `OpenHarmony.p12`(口令是公开的默认值 123456)、`OpenHarmonyApplication.pem`、`OpenHarmonyProfileDebug.pem`。
  - 调试 profile `/data/local/tmp/hmhsign/profile-debug.json`(bundle-name 必须是 `com.hmh.desktop.ohos`;可用环境变量 `PROFILE_JSON=` 指定别的)。
  - **本机不需要 java** —— 这正是下面要绕开的东西。
- 检查工具链:

  ```sh
  . /data/local/home/env.sh
  node --version; hvigorw --version; ohpm -v; ls $OHOS_BASE_SDK_HOME; command -v ohos_packing_tool hap-sign-tool
  ```

## 2. 把源码拿进虚拟机(在宿主机上做一次)

宿主机上在仓库根目录执行,把跟踪文件打成一个包再推到设备并解压(`git archive` 不含 node_modules / oh_modules / build,体积小)。**必须带 `-c core.autocrlf=false`**:Windows 上 git 默认会把文本文件转成 CRLF,带 `\r` 的 `.sh` 在设备上跑不起来。(这一节的命令由监督者在宿主机上跑通,2026-12-09。)

```sh
git -c core.autocrlf=false archive --format=tar.gz -o ws.tar.gz HEAD
hdc -t <设备地址> file send ws.tar.gz /data/local/tmp/ws.tar.gz
hdc -t <设备地址> shell "mkdir -p /data/local/home/build/hmh-desktop && tar -xzf /data/local/tmp/ws.tar.gz -C /data/local/home/build/hmh-desktop"
```

虚拟机里工作区是 `/data/local/home/build/hmh-desktop`,里面应有 `apps/ohos/AppScope/app.json5`(versionName 0.2.18)、`apps/ohos/entry`、`apps/ohos/build-profile.json5`。

## 3. 构建 + 签名 + 安装 + 启动

全部在虚拟机里执行。脚本会自己 source `env.sh`,不用手动 source。

```sh
cd /data/local/home/build/hmh-desktop
sh apps/ohos/scripts/vm-build.sh                 # 全套
sh apps/ohos/scripts/vm-build.sh --build-only    # 只构建 + 签名(产物在 /data/local/tmp/hmh-vm-build/out/)
sh apps/ohos/scripts/vm-build.sh --launch        # 只启动
```

产物:

- `/data/local/tmp/hmh-vm-build/out/hmh-vm-unsigned.hap`:未签名包(本机两次独立构建 SHA-256 相同,可复现)。
- `/data/local/tmp/hmh-vm-build/out/hmh-vm-signed.hap`:签名包,可直接 `bm install -p`。
- `/data/local/tmp/hmh-vm-build/out/hvigor.log`:hvigor 完整输出。
- `/data/local/tmp/hmh-vm-build/proj/`:工程副本(可删,脚本每次重建)。

验证:

```sh
bm dump -n com.hmh.desktop.ohos | grep -o '"versionName": "[^"]*"\|"apiTargetVersion": [0-9]*' | sort -u
#   "apiTargetVersion": 23   "versionName": "0.2.18"
aa start -a EntryAbility -b com.hmh.desktop.ohos
uitest dumpLayout -p /data/local/tmp/lay.json     # 导出界面结构核对文字(含「host 状态 / 已连接」)
snapshot_display -f /data/local/tmp/x.jpeg        # 截图
```

## 4. 脚本做了什么(想手工执行时照这个顺序)

```sh
. /data/local/home/env.sh
cd /data/local/home/build/hmh-desktop/apps/ohos

# (a) 工程副本:只拷构建需要的文件,不带 local.properties(SDK 路径由 env.sh 的 OHOS_BASE_SDK_HOME 提供)
mkdir -p /data/local/tmp/hmh-vm-build/proj
tar -cf - AppScope entry hvigor hvigorfile.ts hvigorw.json5 build-profile.json5 oh-package.json5 | \
  (cd /data/local/tmp/hmh-vm-build/proj && tar -xf -)
cd /data/local/tmp/hmh-vm-build/proj

# (b) 本机 SDK 是 23,工程按 20 写:只在副本里改 compile/target(compatibleSdkVersion 保持 20)
sed -i 's/"compileSdkVersion": 20/"compileSdkVersion": 23/; s/"targetSdkVersion": 20/"targetSdkVersion": 23/' build-profile.json5

# (c) 依赖(本工程 dependencies 为空,基本是空操作)
ohpm install --all

# (d) 编译。PackageHap 会因为没有 java 报 "spawn java ENOENT" 并以 255 退出 —— 预期现象,
#     CompileArkTS 与资源任务已经产出。必须 --no-daemon。
hvigorw assembleHap --mode module -p product=default -p buildMode=debug --no-daemon
ls entry/build/default/intermediates/loader_out/default/ets/modules.abc    # 有这个文件 = 编译成功

# (e) 用本机 C++ 工具打包 hvigor 的中间产物
INTER=entry/build/default/intermediates; OUT=entry/build/default/outputs/default
cp -f $INTER/source_map/default/sourceMaps.map $INTER/loader_out/default/ets/
ohos_packing_tool pack --mode hap \
  --json-path $INTER/res/default/module.json \
  --resources-path $INTER/res/default/resources \
  --ets-path $INTER/loader_out/default/ets \
  --index-path $INTER/res/default/resources.index \
  --rpcid-path $INTER/syscap/default/rpcid.sc \
  --pack-info-path $OUT/pack.info \
  --out-path /data/local/tmp/hmh-vm-build/out/hmh-vm-unsigned.hap --force true

# (f) 签名:先 sign-profile 生成 .p7b,再 sign-app(与宿主机装机脚本 vm-sign-v7.sh 同一套参数)
SIG=$OHOS_HOME/signature; TMP=/data/local/tmp/hmhsign
hap-sign-tool sign-profile -keyAlias "OpenHarmony Application Profile Debug" -signAlg SHA256withECDSA -mode localSign \
  -profileCertFile $SIG/OpenHarmonyProfileDebug.pem -inFile $TMP/profile-debug.json \
  -keystoreFile $SIG/OpenHarmony.p12 -keystorePwd 123456 -keyPwd 123456 -outFile $TMP/hmh-profile.p7b
hap-sign-tool sign-app -keyAlias "OpenHarmony Application Release" -signAlg SHA256withECDSA -mode localSign \
  -appCertFile $SIG/OpenHarmonyApplication.pem -profileFile $TMP/hmh-profile.p7b \
  -inFile /data/local/tmp/hmh-vm-build/out/hmh-vm-unsigned.hap \
  -keystoreFile $SIG/OpenHarmony.p12 -keystorePwd 123456 -keyPwd 123456 \
  -outFile /data/local/tmp/hmh-vm-build/out/hmh-vm-signed.hap

# (g) 安装 + 启动
bm install -p /data/local/tmp/hmh-vm-build/out/hmh-vm-signed.hap
uinput -T -c 640 646                    # 解锁(屏幕亮着可省)
aa start -a EntryAbility -b com.hmh.desktop.ohos
```

## 5. 常见坑

| 现象 | 原因 | 解法 |
|---|---|---|
| `ERROR: Unable to find the following components: toolchains:20 ArkTS:20 js:20 native:20 previewer:20` | 工程按 API 20 写,本机只有 SDK 23;hvigor 不接受命令行覆盖 SDK 版本,还会尝试联网下载 | 在副本里把 `build-profile.json5` 的 `compileSdkVersion`/`targetSdkVersion` 改成本机 SDK 级别(`compatibleSdkVersion` 不动)。脚本已做 |
| `WARN: Request failed with status code 400 … getSdkList … TypeError: datas is not iterable` | hvigor 去(repo.harmonyos.com)拉组件列表,设备无外网 | 只是 WARN,不影响;SDK 已在本地 |
| `ERROR: Failed :entry:default@PackageHap… spawn java ENOENT` → `BUILD FAILED`,退出码 255 | PackageHap 是 Java 写的,本机没有 java | 不用管;确认 `modules.abc` 已产出且日志里没有 `ArkTS Compiler Error`,再用 `ohos_packing_tool` 打包。脚本会按这个条件判断 |
| `--pkg-context-path … must be pkgContextInfo.json file` | 本工程没开 `useNormalizedOHMUrl`,hvigor 不生成 `pkgContextInfo.json` | 文件存在才传这个参数 |
| hvigor 守护进程卡住、下次构建行为怪异 | `--no-daemon` 没带 | 始终带 `--no-daemon`;必要时 `hvigorw --stop-daemon-all` |
| `hvigorw.json5` 写 6.26.4,本机 hvigor 是 6.20.0 | `hvigor/hvigor-config.json5` 的 dependencies 为空,hvigorw 直接链接本机版本 | 不用处理;CLI 显示 `6.20.0` 是对的 |
| node 启动即崩 / V8 Fatal | 本机 node 必须关闭 JIT | `. env.sh` 已注入 `NODE_OPTIONS=--jitless`;手工调 node 时别忘加 `--jitless` |
| 签名后安装报 profile / 签名不匹配 | 用了别的 bundle 的 profile,或 .p7b 是旧的 | 先 `sign-profile` 用 `profile-debug.json` 重新生成 .p7b,再 `sign-app` |
| 一条命令卡到工具超时 | 编译约 30 s,加上签名安装约 35 s | 后台跑 `… > log 2>&1 &` 再轮询日志 |
| 想在真机上而不是虚拟机跑 | ABI 不同(虚拟机 x86_64,真机 arm64) | 本工程没有 native 库,按理 HAP 与 ABI 无关、可直接装;有 .so 时按 ABI 传 `--lib-path`。**这一条没有在真机上验证过**,只是按工程现状推断 |

## 6. 和宿主机构建的差别

宿主机(DevEco,API 20)与虚拟机(API 23)从同一份源码构建的包:`versionName`/`versionCode`/bundle 完全相同,zip 条目名集合相同,在设备上的主界面结构(`uitest dumpLayout`)逐节点一致;只有 `targetAPIVersion`(20 vs 23)、`releaseType` 和由 SDK 版本决定的 `modules.abc`/`resources.index`/`rpcid.sc` 字节不同。详细数字见 `evidence/ohos/v7/loc4-build-in-vm.txt`。

换回宿主机包:在宿主机上 `hdc file send` 宿主机的未签名包到 `/data/local/tmp/`,在虚拟机里用上面第 (f)(g) 步同样的命令签名、安装即可(profile-debug.json 是同一份)。
