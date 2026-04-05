"use client";

import { LineChart, Line, ResponsiveContainer, Tooltip } from "recharts";

interface SparklineProps {
  data: number[];
  color?: string;
}

export function Sparkline({ data, color = "#22c55e" }: SparklineProps) {
  const points = data.map((v, i) => ({ i, v }));
  return (
    <ResponsiveContainer width={100} height={36}>
      <LineChart data={points}>
        <Line
          type="monotone"
          dataKey="v"
          stroke={color}
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
        <Tooltip
          content={({ active, payload }) =>
            active && payload?.length ? (
              <div className="bg-card border border-primary/20 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-mono text-primary shadow-lg shadow-primary/5">
                ${Number(payload[0].value ?? 0).toFixed(0)}
              </div>
            ) : null
          }
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
