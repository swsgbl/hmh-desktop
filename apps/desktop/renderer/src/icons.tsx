/**
 * Icon —— Lucide 薄封装(ISC;24 网格、圆端点)。蓝本 §9:stroke 1.75,选中态用实心
 * (fill="currentColor")。调用面保持 `<Icon name=… />`;尺寸走 class(12 / 16 / 20 / 44)。
 * stroke=currentColor 随文字色。图标一律 aria-hidden;icon-only 按钮的 accessible name
 * 由调用方 aria-label 提供(i18n L.*)。不携带 Apple 资产(SF Symbols)。
 */
import type { ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Archive, ArrowDown, ArrowDownToLine, ArrowUp, AtSign, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown,
  CircleAlert, CircleCheck, CircleX, Cog, Command, Copy, CornerDownLeft, FileCheck2, FileDiff, File as FileIcon, FlaskConical, Folder, FolderOpen, FolderPlus,
  Gauge, GitFork, Info, Keyboard, Languages, ListFilter, LoaderCircle, LogOut, Menu, Monitor, Moon, Package, Palette, PanelLeft,
  PanelLeftClose, PanelLeftOpen, PanelRight, Paperclip, Pencil, Plus, RefreshCw, RotateCw, ScrollText, Search, Settings,
  Shield, ShieldAlert, ShieldCheck, SlidersHorizontal, Smartphone, Sparkles, Square, SquarePen, Star, Sun, Trash2, TriangleAlert, X, Zap,
  Ellipsis, Terminal, Globe, Wrench, ListTree, Hexagon, Brain, ExternalLink,
} from 'lucide-react';

export type IconName =
  /** 侧栏开关(蓝本:PanelLeft / 展开态 PanelLeftOpen) */
  | 'sidebar' | 'sidebar-open'
  /** 旧调用面仍用的方向箭头(收起/展开侧栏) */
  | 'panel-collapse' | 'panel-expand'
  | 'new-session' | 'search' | 'list-filter'
  | 'chevron-down' | 'chevron-right' | 'chevron-left' | 'chevrons-up-down'
  | 'folder' | 'folder-open' | 'folder-plus' | 'file'
  | 'model' | 'inspector' | 'settings' | 'more' | 'menu' | 'sliders'
  | 'send' | 'stop' | 'plus' | 'paperclip' | 'at-sign'
  | 'star' | 'star-filled' | 'download' | 'archive' | 'trash' | 'pencil'
  | 'check' | 'x' | 'loader' | 'triangle-alert' | 'shield' | 'shield-alert' | 'package' | 'file-check'
  /** 检查器页签 */
  | 'gauge' | 'file-diff' | 'flask' | 'scroll-text' | 'smartphone' | 'git-fork'
  | 'copy' | 'arrow-up' | 'arrow-down' | 'rotate-cw' | 'circle-alert' | 'info' | 'keyboard' | 'languages'
  | 'sun' | 'moon' | 'cog'
  /** 设置页签 / Toast / 更多菜单 */
  | 'palette' | 'monitor' | 'shield-check' | 'circle-check' | 'circle-x' | 'log-out' | 'command' | 'zap'
  | 'corner-down-left' | 'refresh'
  /** 会话流工具类别 / 向导品牌图标(W3)/ 思考块 */
  | 'terminal' | 'globe' | 'wrench' | 'steps' | 'hexagon' | 'brain'
  /** 配置模型服务:去官网取密钥的链接(KEY1) */
  | 'external-link';

export type IconSize = 12 | 16 | 20 | 44;

const MAP: Record<IconName, LucideIcon> = {
  'sidebar': PanelLeft,
  'sidebar-open': PanelLeftOpen,
  'panel-collapse': PanelLeftClose,
  'panel-expand': PanelLeftOpen,
  'new-session': SquarePen,
  'search': Search,
  'list-filter': ListFilter,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'chevron-left': ChevronLeft,
  'chevrons-up-down': ChevronsUpDown,
  'folder': Folder,
  'folder-open': FolderOpen,
  'folder-plus': FolderPlus,
  'file': FileIcon,
  'model': Sparkles,
  'inspector': PanelRight,
  'settings': Settings,
  'more': Ellipsis,
  'menu': Menu,
  'sliders': SlidersHorizontal,
  'send': ArrowUp,
  'stop': Square,
  'plus': Plus,
  'paperclip': Paperclip,
  'at-sign': AtSign,
  'star': Star,
  'star-filled': Star,
  'download': ArrowDownToLine,
  'archive': Archive,
  'trash': Trash2,
  'pencil': Pencil,
  'check': Check,
  'x': X,
  'loader': LoaderCircle,
  'triangle-alert': TriangleAlert,
  'shield': Shield,
  'shield-alert': ShieldAlert,
  'package': Package,
  'file-check': FileCheck2,
  'gauge': Gauge,
  'file-diff': FileDiff,
  'flask': FlaskConical,
  'scroll-text': ScrollText,
  'smartphone': Smartphone,
  'git-fork': GitFork,
  'copy': Copy,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'rotate-cw': RotateCw,
  'circle-alert': CircleAlert,
  'info': Info,
  'keyboard': Keyboard,
  'languages': Languages,
  'sun': Sun,
  'moon': Moon,
  'cog': Cog,
  'palette': Palette,
  'monitor': Monitor,
  'shield-check': ShieldCheck,
  'circle-check': CircleCheck,
  'circle-x': CircleX,
  'log-out': LogOut,
  'command': Command,
  'zap': Zap,
  'corner-down-left': CornerDownLeft,
  'refresh': RefreshCw,
  'terminal': Terminal,
  'globe': Globe,
  'wrench': Wrench,
  'steps': ListTree,
  'hexagon': Hexagon,
  'brain': Brain,
  'external-link': ExternalLink,
};

const ALWAYS_FILLED: ReadonlySet<IconName> = new Set<IconName>(['star-filled']);

export function Icon({
  name, className, size = 16, filled = false,
}: { name: IconName; className?: string; size?: IconSize; filled?: boolean }): ReactElement {
  const Glyph = MAP[name];
  const solid = filled || ALWAYS_FILLED.has(name);
  return (
    <Glyph
      className={`hmh-icon hmh-icon-${size}${className !== undefined ? ` ${className}` : ''}`}
      strokeWidth={1.75}
      fill={solid ? 'currentColor' : 'none'}
      aria-hidden="true"
      focusable="false"
    />
  );
}
