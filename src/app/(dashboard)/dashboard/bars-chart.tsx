"use client";

import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";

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
