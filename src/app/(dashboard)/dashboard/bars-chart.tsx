"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function BarsChart({ data, suffix, max, title }: { data: { label: string; value: number; raw: number | null }[]; suffix: string; max?: number; title: string }) {
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart data={data} margin={{ top: 18, right: 4, bottom: 0, left: 4 }} accessibilityLayer title={title}>
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#475569" }} interval={0} />
        <YAxis hide domain={[0, max ?? "dataMax"]} />
        <Bar dataKey="value" fill="#3b82f6" radius={[4, 4, 0, 0]} minPointSize={2} isAnimationActive={false}>
          <LabelList dataKey="raw" position="top" fontSize={12} fill="#475569" formatter={(value: unknown) => (value === null || value === undefined ? "—" : `${value}${suffix}`)} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

type Point = { label: string; value: number };

const tooltipStyle = { borderRadius: 8, border: "1px solid var(--head-line)", background: "var(--viz-surface)", color: "var(--heading)", fontSize: 12 };

/** Garis naik-turun satu seri (tren). Angka langsung hanya pada titik terakhir dan tertinggi; sisanya lewat tooltip. */
export function TrendLine({ data, unit, title }: { data: Point[]; unit: string; title: string }) {
  const max = Math.max(...data.map((d) => d.value));
  const show = new Set([data.length - 1, data.findIndex((d) => d.value === max)]);

  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <AreaChart data={data} margin={{ top: 22, right: 16, bottom: 0, left: 16 }} accessibilityLayer title={title}>
        <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#475569" }} interval={0} />
        <YAxis hide domain={[0, "dataMax"]} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${value} ${unit}`, ""]} separator="" cursor={{ stroke: "var(--head-line)" }} />
        <Area type="linear" dataKey="value" stroke="var(--viz-1)" strokeWidth={2} fill="var(--viz-1)" fillOpacity={0.1} isAnimationActive={false}
          dot={{ r: 4, fill: "var(--viz-1)", stroke: "var(--viz-surface)", strokeWidth: 2 }} activeDot={{ r: 6 }}>
          <LabelList dataKey="value" position="top" content={({ x, y, value, index }) => (show.has(Number(index)) ? <text x={Number(x)} y={Number(y) - 10} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--heading)">{value}</text> : null)} />
        </Area>
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Donat bagian-dari-keseluruhan. Identitas dan angka juga ada pada legenda, jadi tidak bergantung pada warna. */
export function Donut({ data, unit, title }: { data: (Point & { color: string })[]; unit: string; title: string }) {
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <PieChart accessibilityLayer title={title}>
        <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [`${value} ${unit}`, String(name)]} />
        <Pie data={data} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="100%" startAngle={90} endAngle={-270} stroke="var(--viz-surface)" strokeWidth={2} isAnimationActive={false}>
          {data.map((slice) => <Cell key={slice.label} fill={slice.color} />)}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}
