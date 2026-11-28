import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, Bot, BriefcaseBusiness, Info, RefreshCw,
  CalendarDays, Check, CheckCircle2, ChevronDown, CircleHelp, Clock3, Command,
  FileText, Folder, Globe, Heart, Image, LayoutDashboard, ListChecks, LockKeyhole,
  Mail, Megaphone, Menu, MessagesSquare, Monitor, MoreHorizontal, PanelsTopLeft,
  Play, Plus, Search, Send, Settings, ShieldCheck, Sparkles, Store, Target,
  Video, X, Zap, type LucideIcon,
} from 'lucide-react';

const iconMap: Record<string, LucideIcon> = {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, Bot, BriefcaseBusiness, Info, RefreshCw,
  CalendarDays, Check, CheckCircle2, ChevronDown, CircleHelp, Clock3, Command,
  FileText, Folder, Globe, Heart, Image, LayoutDashboard, ListChecks, LockKeyhole,
  Mail, Megaphone, Menu, MessagesSquare, Monitor, MoreHorizontal, PanelsTopLeft,
  Play, Plus, Search, Send, Settings, ShieldCheck, Sparkles, Store, Target,
  Video, X, Zap,
};

export function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  const Component = iconMap[name] ?? Sparkles;
  return <Component size={size} strokeWidth={1.8} className={className} aria-hidden="true" />;
}
