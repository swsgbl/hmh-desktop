// v7 装机脚本 (基线 + 迭代共用): 产物 hap → 设备侧 profile 签名 → 安装 → 解锁 → 启动 → 截图
// 配方来源: .hm-tmp/sign0213b.sh (debug profile + release key 双签) + scripts/deploy.mjs
// 用法: node scripts/v7-baseline.mjs [--hap <path>] [--tag <name>] [--no-build]
//   --tag 决定截图文件名 evidence/ohos/v7/<tag>.jpeg (默认 baseline-home)
import { execSync } from 'node:child_process';
import { existsSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

const HERE = dirname(fileURLToPath(import.meta.url));
const OHOS = join(HERE, '..');
const TARGET = process.env.HMH_HDC_TARGET || '192.168.161.137:10178';
const BUNDLE = 'com.hmh.desktop.ohos';
const HAP = argOf('--hap', join(OHOS, 'entry', 'build', 'default', 'outputs', 'default', 'entry-default-unsigned.hap'));
const TAG = argOf('--tag', 'baseline-home');
const SHOT = join(OHOS, '..', '..', 'evidence', 'ohos', 'v7', TAG + '.jpeg');
const PROFILE_SRC = join(OHOS, '.hm-tmp', 'profile-debug.json');

function run(cmd, label, opt = {}) {
  console.log(`\n$ [${label}] ${cmd.slice(0, 100)}`);
  try {
    const out = execSync(cmd, { encoding: 'utf8', timeout: 300000, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines = out.trim().split('\n');
    console.log(lines.slice(-opt.tail ?? 6).join('\n'));
    return out;
  } catch (e) {
    const msg = ((e.stdout || '') + (e.stderr || '') + (e.message || '')).trim();
    console.log('!! FAILED:\n' + msg.split('\n').slice(-15).join('\n'));
    if (!opt.soft) process.exit(1);
    return '';
  }
}

if (!existsSync(HAP)) { console.error('!! hap 不存在: ' + HAP); process.exit(1); }
console.log('HAP', HAP, statSync(HAP).size, 'bytes', statSync(HAP).mtime.toISOString());

// 0. 构建(可选)
if (!args.includes('--no-build')) {
  const out = run(`cmd /c "cd /d "${OHOS}" && hvigorw.bat assembleHap --mode module -p product=default -p buildMode=debug --no-daemon 2>&1"`, 'hvigor build', { tail: 25 });
  if (!/BUILD SUCCESSFUL/.test(out)) { console.error('!! BUILD FAILED'); process.exit(1); }
}

// 1. 设备侧签名脚本: profile 签名 + app 签名 + 安装
//    注意: 本工程 compileSdkType=OpenHarmony(API20), 设备 KaihongOS 6.1.1 API23 直接装;
//    patch-api23(60101023 编码) 反触发 9568297 older sdk version, 所以不 patch。
const SIGN_SH = `#!/bin/sh
set -e
SIG=/data/local/home/.ohos/signature
TMP=/data/local/tmp/hmhsign
mkdir -p $TMP
hap-sign-tool sign-profile -keyAlias "OpenHarmony Application Profile Debug" -signAlg SHA256withECDSA -mode localSign \\
  -profileCertFile $SIG/OpenHarmonyProfileDebug.pem \\
  -inFile $TMP/profile-debug.json \\
  -keystoreFile $SIG/OpenHarmony.p12 -keystorePwd 123456 -keyPwd 123456 \\
  -outFile $TMP/hmh-profile.p7b
hap-sign-tool sign-app -keyAlias "OpenHarmony Application Release" -signAlg SHA256withECDSA -mode localSign \\
  -appCertFile $SIG/OpenHarmonyApplication.pem \\
  -profileFile $TMP/hmh-profile.p7b \\
  -inFile /data/local/tmp/v7-unsigned.hap \\
  -keystoreFile $SIG/OpenHarmony.p12 -keystorePwd 123456 -keyPwd 123456 \\
  -outFile /data/local/tmp/v7-signed.hap
bm install -p /data/local/tmp/v7-signed.hap
echo "=== INSTALLED ==="`;
const signLocal = join(HERE, 'vm-sign-baseline.sh');
writeFileSync(signLocal, SIGN_SH.replace(/\r?\n/g, '\n'));

run(`hdc -t ${TARGET} shell "mkdir -p /data/local/tmp/hmhsign"`, 'mkdir', { soft: true });
run(`hdc -t ${TARGET} file send "${signLocal}" /data/local/tmp/vm-sign-v7.sh`, 'push sign.sh');
run(`hdc -t ${TARGET} file send "${PROFILE_SRC}" /data/local/tmp/hmhsign/profile-debug.json`, 'push profile.json');
run(`hdc -t ${TARGET} file send "${HAP}" /data/local/tmp/v7-unsigned.hap`, 'push hap');
const inst = run(`hdc -t ${TARGET} shell "sh /data/local/tmp/vm-sign-v7.sh"`, 'sign+install', { tail: 12 });
if (!/=== INSTALLED ===/.test(inst)) { console.error('!! INSTALL FAILED'); process.exit(1); }

// 2. 解锁(锁屏时 aa start 被拒 10106102) → 启动 → 截图
//    实测: uitest uiInput click / 上滑都不被锁屏接受; 唯一有效 = uinput -T -c 640 646(登录按钮 bounds [536,628][744,664])
for (let i = 0; i < 3; i++) {
  run(`hdc -t ${TARGET} shell "uinput -T -c 640 646"`, 'unlock click', { soft: true });
  await new Promise(r => setTimeout(r, 2200));
  const probe = run(`hdc -t ${TARGET} shell "aa start -a EntryAbility -b ${BUNDLE}"`, 'launch', { soft: true, tail: 3 });
  if (/start ability successfully/.test(probe)) break;
}
await new Promise(r => setTimeout(r, 4000));
run(`hdc -t ${TARGET} shell "snapshot_display -f /data/local/tmp/v7-shot.jpeg"`, 'snapshot');
run(`hdc -t ${TARGET} file recv /data/local/tmp/v7-shot.jpeg "${SHOT}"`, 'recv');
console.log('\nDONE →', SHOT);
