#!/bin/sh
set -e
SIG=/data/local/home/.ohos/signature
TMP=/data/local/tmp/hmhsign
mkdir -p $TMP
hap-sign-tool sign-profile -keyAlias "OpenHarmony Application Profile Debug" -signAlg SHA256withECDSA -mode localSign \
  -profileCertFile $SIG/OpenHarmonyProfileDebug.pem \
  -inFile $TMP/profile-debug.json \
  -keystoreFile $SIG/OpenHarmony.p12 -keystorePwd 123456 -keyPwd 123456 \
  -outFile $TMP/hmh-profile.p7b
hap-sign-tool sign-app -keyAlias "OpenHarmony Application Release" -signAlg SHA256withECDSA -mode localSign \
  -appCertFile $SIG/OpenHarmonyApplication.pem \
  -profileFile $TMP/hmh-profile.p7b \
  -inFile /data/local/tmp/v7-unsigned.hap \
  -keystoreFile $SIG/OpenHarmony.p12 -keystorePwd 123456 -keyPwd 123456 \
  -outFile /data/local/tmp/v7-signed.hap
bm install -p /data/local/tmp/v7-signed.hap
echo "=== INSTALLED ==="