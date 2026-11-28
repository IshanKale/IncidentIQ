import type { LucideIcon } from "lucide-react";
export function MetricCard({ label, value, detail, icon: Icon, tone = "default" }: { label: string; value: string | number; detail: string; icon: LucideIcon; tone?: string }) { return <article className={`metric-card ${tone}`}><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div><Icon size={19}/></article>; }
