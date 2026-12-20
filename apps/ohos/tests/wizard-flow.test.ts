/**
 * v7 O3-9 向导六步骨架纯逻辑单测(只增不减)。
 * 运行: node --import tsx --test apps/ohos/tests/wizard-flow.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_ORDER, STEP_NAMES_ZH, STEP_NAMES_EN, ADVANCE_GUARD_MS, DETECT_HOLD_MS,
  pageIndex, stepState, backTarget, backDisabled, afterDetect, routeSelect,
  configModeFor, configCanSkip, configShowsProviderForm, installTitle, detectText,
  pickTarget, pollLabel, POLL_MAX, tokenToPersist,
  DEFAULT_DETECT_PICK, confirmDetect, detectEntry, DetectPick
} from './wizard-flow.ts'

test('O3-9 页序 = Windows PAGE_ORDER: welcome/detect/select/install/config/done', () => {
  assert.deepEqual(PAGE_ORDER, ['welcome', 'detect', 'select', 'install', 'config', 'done'])
  assert.equal(pageIndex('welcome'), 0)
  assert.equal(pageIndex('done'), 5)
})

test('O3-9 步骤条 6 项中英文页名', () => {
  assert.equal(STEP_NAMES_ZH.length, 6)
  assert.equal(STEP_NAMES_EN.length, 6)
  assert.deepEqual(STEP_NAMES_ZH, ['欢迎', '检测', '选择', '安装', '配置', '完成'])
  assert.deepEqual(STEP_NAMES_EN, ['Welcome', 'Detect', 'Select', 'Install', 'Config', 'Done'])
})

test('O3-9 步骤条状态: 当前 on / 已过 past / 未到 todo', () => {
  assert.equal(stepState(2, 2), 'on')
  assert.equal(stepState(0, 2), 'past')
  assert.equal(stepState(5, 2), 'todo')
})

test('O3-9 上一步目标 = Windows back(): detect→welcome; select/config 按是否检测到', () => {
  assert.equal(backTarget('detect', false), 'welcome')
  assert.equal(backTarget('select', true), 'detect')
  assert.equal(backTarget('select', false), 'welcome')
  assert.equal(backTarget('config', true), 'detect')
  assert.equal(backTarget('config', false), 'select')
  assert.equal(backTarget('done', false), 'config')
  assert.equal(backTarget('welcome', false), null)
  assert.equal(backTarget('install', false), null)
})

test('O3-9 上一步禁用: welcome / install(含安装进行中)', () => {
  assert.equal(backDisabled('welcome'), true)
  assert.equal(backDisabled('install'), true)
  assert.equal(backDisabled('detect'), false)
  assert.equal(backDisabled('select'), false)
  assert.equal(backDisabled('config'), false)
  assert.equal(backDisabled('done'), false)
})

test('O3-9 检测结果路由: 未检测到 → select(FIX-16 改为与 Windows 一致: 检测到停在检测页, 不自动跳)', () => {
  assert.equal(afterDetect(true), null)
  assert.equal(afterDetect(false), 'select')
})

test('FIX-16 检测页确认(Windows confirmDetect): 使用它 → config(本机模式); 仍要下载新版 → select', () => {
  assert.equal(confirmDetect('use'), 'config')
  assert.equal(confirmDetect('new'), 'select')
})

test('FIX-16 检测页默认选中 = 使用它(Windows detectChoice 初值 use)', () => {
  assert.equal(DEFAULT_DETECT_PICK, 'use')
})

test('FIX-16 检测页地址行 = 探测入口 127.0.0.1:7788(不是已保存的 baseUrl; Windows 显示 detect.entry)', () => {
  assert.equal(detectEntry(), 'http://127.0.0.1:7788')
})

test('FIX-16 检测页上一步 → 欢迎页; 检测到后从 select/config 回退到 detect(Windows back)', () => {
  assert.equal(backTarget('detect', true), 'welcome')
  assert.equal(backTarget('detect', false), 'welcome')
  const p: DetectPick = 'new'
  assert.equal(confirmDetect(p), 'select')
})

test('O3-9 选择路由: ① install+开始等待 / ② config 远程 / ③ done', () => {
  assert.deepEqual(routeSelect('install'), { page: 'install', startPoll: true })
  assert.deepEqual(routeSelect('remote'), { page: 'config', startPoll: false })
  assert.deepEqual(routeSelect('demo'), { page: 'done', startPoll: false })
  assert.equal(pickTarget('install'), 'install')
  assert.equal(pickTarget('remote'), 'config')
  assert.equal(pickTarget('demo'), 'done')
})

test('O3-9 配置页模式: 选② 远程 → 同页填地址与令牌; 其余 → Provider 表单', () => {
  assert.equal(configModeFor('remote'), 'remote')
  assert.equal(configModeFor('install'), 'local')
  assert.equal(configModeFor('demo'), 'local')
  assert.equal(configShowsProviderForm('remote'), false)
  assert.equal(configShowsProviderForm('local'), true)
})

test('O3-9 配置页自动跳完成: local 看已有 Provider; remote 看地址非空', () => {
  assert.equal(configCanSkip(true, 'local', ''), true)
  assert.equal(configCanSkip(false, 'local', ''), false)
  assert.equal(configCanSkip(false, 'remote', 'http://192.168.1.2:7788'), true)
  assert.equal(configCanSkip(false, 'remote', '   '), false)
})

test('O3-9 安装页标题三态', () => {
  assert.equal(installTitle(true, false, true), '正在安装 hmh 内核…')
  assert.equal(installTitle(false, true, true), '安装完成')
  assert.equal(installTitle(false, false, true), '安装 hmh 内核')
  assert.equal(installTitle(false, true, false), 'Installation complete')
})

test('O3-9 检测页文案: 带/不带版本号 + 英文(FIX-16: 与 Windows i18n 原文一致)', () => {
  assert.equal(detectText(false, '', true), '正在检测本机 hmh 内核…')
  assert.equal(detectText(true, '0.2.16', true), '检测到已安装 hmharness v0.2.16')
  assert.equal(detectText(true, '', true), '检测到已安装 hmharness ')
  assert.equal(detectText(true, '0.2.16', false), 'Detected hmharness v0.2.16 already installed')
})

test('O3-9 常量 = Windows 时序 + 既有轮询不回退', () => {
  assert.equal(ADVANCE_GUARD_MS, 300)
  assert.equal(DETECT_HOLD_MS, 700)
  assert.equal(POLL_MAX, 60)
  assert.equal(pollLabel(3, true), '已自动等待本机服务就绪… (3/60)')
  assert.equal(pollLabel(3, false), 'Waiting for the local service… (3/60)')
})

test('FIX-13 配置页令牌留空 = 保留本机已存令牌(不清空 → 不 403);填了才覆盖', () => {
  assert.equal(tokenToPersist('', 'tok-keep'), 'tok-keep')
  assert.equal(tokenToPersist('   ', 'tok-keep'), 'tok-keep')
  assert.equal(tokenToPersist('tok-new', 'tok-keep'), 'tok-new')
  assert.equal(tokenToPersist('  tok-new  ', 'tok-keep'), 'tok-new')
  assert.equal(tokenToPersist('', ''), '')
})
