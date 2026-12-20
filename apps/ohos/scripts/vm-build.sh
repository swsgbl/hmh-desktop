#!/bin/sh
# apps/ohos/scripts/vm-build.sh —— 在深开鸿虚拟机 / OpenHarmony 设备本机从源码构建 HMH Desktop 的 HAP。
# 不改工程里宿主机在用的文件(API 20 / local.properties / DevEco);在 /data/local/tmp 的副本里把
# compile/targetSdkVersion 改成本机 SDK 的 API 级别,hvigor 编译后用本机 C++ 的 ohos_packing_tool 打包。
#
# 用法(全部在虚拟机里执行,不需要先 source env.sh):
#   sh apps/ohos/scripts/vm-build.sh                 # 构建 → 签名 → 安装 → 启动
#   sh apps/ohos/scripts/vm-build.sh --build-only    # 只构建 + 签名,不安装
#   sh apps/ohos/scripts/vm-build.sh --launch        # 只启动(包已装好时)
# 环境变量:
#   WORKDIR   工作目录(默认 /data/local/tmp/hmh-vm-build),产物在其 out/ 下
#   API_LEVEL 本机 SDK 级别(默认取 $OHOS_BASE_SDK_HOME 下最大的目录,如 23)
set -e

SCRIPT="$0"
case "$SCRIPT" in */*) APPDIR="$(cd "$(dirname "$SCRIPT")/.." && pwd)" ;; *) APPDIR="$(pwd)" ;; esac
APPS_OHOS="$(cd "$APPDIR" && pwd)"

. "${HOME:-/data/local/home}/env.sh" >/dev/null 2>&1
WORKDIR="${WORKDIR:-/data/local/tmp/hmh-vm-build}"
BUNDLE=com.hmh.desktop.ohos
ABILITY=EntryAbility
SIG="$OHOS_HOME/signature"
PROFILE_JSON="${PROFILE_JSON:-/data/local/tmp/hmhsign/profile-debug.json}"
PROFILE_P7B="$WORKDIR/hmh-profile.p7b"

[ -f "$APPS_OHOS/build-profile.json5" ] || { echo "ERROR: $APPS_OHOS/build-profile.json5 not found (run from repo root or apps/ohos)" >&2; exit 1; }
[ -f "$PROFILE_JSON" ] || { echo "ERROR: missing debug profile $PROFILE_JSON" >&2; exit 1; }

# 本机 SDK 级别:取 $OHOS_BASE_SDK_HOME 下最大的数字目录
if [ -z "${API_LEVEL:-}" ]; then
  API_LEVEL="$(ls "$OHOS_BASE_SDK_HOME" 2>/dev/null | sort -n | tail -1)"
fi
[ -n "$API_LEVEL" ] || { echo "ERROR: cannot determine API_LEVEL under $OHOS_BASE_SDK_HOME" >&2; exit 1; }

case "${1:-}" in
  --build-only) DO_BUILD=1; DO_INSTALL=0; DO_LAUNCH=0 ;;
  --launch)     DO_BUILD=0; DO_INSTALL=0; DO_LAUNCH=1 ;;
  *)            DO_BUILD=1; DO_INSTALL=1; DO_LAUNCH=1 ;;
esac

UNSIGNED="$WORKDIR/out/hmh-vm-unsigned.hap"
SIGNED="$WORKDIR/out/hmh-vm-signed.hap"
LOG="$WORKDIR/out/hvigor.log"

if [ "$DO_BUILD" = 1 ]; then
  echo "[vm-build] source=$APPS_OHOS  api=$API_LEVEL  workdir=$WORKDIR"
  mkdir -p "$WORKDIR/out"
  # 1) 工程副本(只拷构建需要的文件;不带 .git / oh_modules / build / local.properties)
  PROJ="$WORKDIR/proj"
  rm -rf "$PROJ" 2>/dev/null || true
  mkdir -p "$PROJ"
  (cd "$APPS_OHOS" && tar -cf - AppScope entry hvigor hvigorfile.ts hvigorw.json5 build-profile.json5 oh-package.json5 \
     hvigorw 2>/dev/null | (cd "$PROJ" && tar -xf -)) || \
  (cd "$APPS_OHOS" && tar -cf - AppScope entry hvigor hvigorfile.ts hvigorw.json5 build-profile.json5 oh-package.json5 | (cd "$PROJ" && tar -xf -))
  # 副本里不带 local.properties:SDK 路径由 env.sh 的 OHOS_BASE_SDK_HOME 提供

  # 2) 副本里把 compile/targetSdkVersion 改成本机 SDK 级别(compatibleSdkVersion 保持宿主机的值)
  sed -i "s/\"compileSdkVersion\"[[:space:]]*:[[:space:]]*[0-9]*/\"compileSdkVersion\": $API_LEVEL/; \
          s/\"targetSdkVersion\"[[:space:]]*:[[:space:]]*[0-9]*/\"targetSdkVersion\": $API_LEVEL/" "$PROJ/build-profile.json5"
  grep -n "SdkVersion" "$PROJ/build-profile.json5"

  # 3) 依赖(本工程 dependencies 为空,ohpm install 只生成 oh_modules 锁文件;有依赖时需要镜像可达)
  (cd "$PROJ" && ohpm install --all >/dev/null 2>&1) || echo "[vm-build] WARN: ohpm install failed (ok when dependencies are empty)"

  # 4) hvigor 编译。本机没有 java,PackageHap 任务会以 "spawn java ENOENT" 失败 —— 这是预期的,
  #    CompileArkTS 与资源任务已经产出,第 5) 步用 C++ 工具打包。必须 --no-daemon(守护进程在无 java 环境下会反复失败)。
  set +e
  (cd "$PROJ" && hvigorw assembleHap --mode module -p product=default -p buildMode=debug --no-daemon) >"$LOG" 2>&1
  HVIGOR_RC=$?
  set -e
  sed 's/\x1b\[[0-9;]*m//g' "$LOG" | grep -E "BUILD (SUCCESSFUL|FAILED)|Finished :entry:default@(CompileArkTS|ProcessCompiledResources)|ERROR: (Failed|spawn|ArkTS)" | head -20
  INTER="$PROJ/entry/build/default/intermediates"
  OUT="$PROJ/entry/build/default/outputs/default"
  if [ ! -f "$INTER/loader_out/default/ets/modules.abc" ]; then
    echo "ERROR: hvigor failed (rc=$HVIGOR_RC) and modules.abc is missing. Tail of $LOG:" >&2
    sed 's/\x1b\[[0-9;]*m//g' "$LOG" | tail -40 >&2
    exit 1
  fi
  if sed 's/\x1b\[[0-9;]*m//g' "$LOG" | grep -qE "COMPILE RESULT:FAIL|Failed :entry:default@CompileArkTS|ArkTS Compiler Error"; then
    echo "ERROR: CompileArkTS failed. See $LOG" >&2; exit 1
  fi
  if [ "$HVIGOR_RC" -ne 0 ] && ! grep -qE "spawn java ENOENT|Failed :entry:default@PackageHap" "$LOG"; then
    echo "ERROR: hvigor exited $HVIGOR_RC for a reason other than PackageHap/java. See $LOG" >&2; exit 1
  fi
  echo "[vm-build] hvigor done (rc=$HVIGOR_RC; PackageHap skipped: no java on this device)"

  # 5) C++ 打包(本机 /bin/ohos_packing_tool),参数与本机 pack_hap.sh 技能一致
  mkdir -p "$OUT"
  cp -f "$INTER/source_map/default/sourceMaps.map" "$INTER/loader_out/default/ets/" 2>/dev/null || true
  LIB_ARGS=""
  if ls "$INTER/stripped_native_libs/default/x86_64/"*.so >/dev/null 2>&1; then
    LIBDIR="$INTER/libs/default"; mkdir -p "$LIBDIR/x86_64"
    cp -f "$INTER/stripped_native_libs/default/x86_64/"*.so "$LIBDIR/x86_64/" 2>/dev/null || true
    STL="$OHOS_BASE_SDK_HOME/$API_LEVEL/native/llvm/lib/x86_64-linux-ohos/c++/libc++_shared.so"
    [ -f "$STL" ] && cp -f "$STL" "$LIBDIR/x86_64/"
    LIB_ARGS="--lib-path $LIBDIR"
  fi
  PKGCTX=""
  [ -f "$INTER/loader/default/pkgContextInfo.json" ] && PKGCTX="--pkg-context-path $INTER/loader/default/pkgContextInfo.json"
  # shellcheck disable=SC2086
  ohos_packing_tool pack --mode hap \
    --json-path "$INTER/res/default/module.json" \
    --resources-path "$INTER/res/default/resources" \
    --ets-path "$INTER/loader_out/default/ets" \
    --index-path "$INTER/res/default/resources.index" \
    --rpcid-path "$INTER/syscap/default/rpcid.sc" \
    --pack-info-path "$OUT/pack.info" \
    $PKGCTX $LIB_ARGS \
    --out-path "$UNSIGNED" --force true 2>&1 | grep -E "\[E\]|error" || true
  [ -f "$UNSIGNED" ] || { echo "ERROR: ohos_packing_tool produced no $UNSIGNED" >&2; exit 1; }
  echo "[vm-build] unsigned: $(ls -l "$UNSIGNED" | sed 's/.*root //')"

  # 6) 签名(与 /data/local/tmp/vm-sign-v7.sh 同一套参数:sign-profile → sign-app)
  # OPENSSL_CONF 必须不设:系统默认的 /system/etc/openssl.cnf 同时启用 default 与 legacy 两个 provider,sign-profile 取私钥要靠 legacy 里的老式算法。
  # 从终端应用里起 hmh 内核、再由它执行本脚本时,环境里的 OPENSSL_CONF 指向终端自带的 openssl.cnf(只有 default),sign-profile 就失败
  # (KEY_PASSWORD_ERROR -114 keypair password error;2026-12-18 实测,指向空文件也一样;sign-app 实测不受影响,两处一起去掉,不留同样的坑)。
  env -u OPENSSL_CONF hap-sign-tool sign-profile -keyAlias "OpenHarmony Application Profile Debug" -signAlg SHA256withECDSA -mode localSign \
    -profileCertFile "$SIG/OpenHarmonyProfileDebug.pem" -inFile "$PROFILE_JSON" \
    -keystoreFile "$SIG/OpenHarmony.p12" -keystorePwd 123456 -keyPwd 123456 -outFile "$PROFILE_P7B" 2>&1 | tail -1
  env -u OPENSSL_CONF hap-sign-tool sign-app -keyAlias "OpenHarmony Application Release" -signAlg SHA256withECDSA -mode localSign \
    -appCertFile "$SIG/OpenHarmonyApplication.pem" -profileFile "$PROFILE_P7B" \
    -inFile "$UNSIGNED" -keystoreFile "$SIG/OpenHarmony.p12" -keystorePwd 123456 -keyPwd 123456 \
    -outFile "$SIGNED" 2>&1 | tail -1
  echo "[vm-build] signed:   $(ls -l "$SIGNED" | sed 's/.*root //')"
  sha256sum "$UNSIGNED" "$SIGNED"
fi

if [ "$DO_INSTALL" = 1 ]; then
  bm install -p "$SIGNED" 2>&1 | tail -1
fi

if [ "$DO_LAUNCH" = 1 ]; then
  uinput -T -c 640 646 >/dev/null 2>&1 || true
  aa force-stop "$BUNDLE" >/dev/null 2>&1 || true
  sleep 1
  aa start -a "$ABILITY" -b "$BUNDLE" 2>&1 | tail -1
  bm dump -n "$BUNDLE" 2>/dev/null | grep -o "\"versionName\": \"[^\"]*\"\|\"apiTargetVersion\": [0-9]*\|\"apiCompatibleVersion\": [0-9]*" | sort -u
fi
