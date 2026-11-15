import React from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ScatterChart, Scatter, ZAxis, Cell, PieChart, Pie, ReferenceLine, ComposedChart,
} from 'recharts';

// Palette catégorielle validée (contraste, daltonisme) sur fond #FAF7F0 — ordre fixe
export const C = { blue: '#2D5BA8', ochre: '#B07A1E', teal: '#00968A', brick: '#B24A3E', navy: '#1F3A6B', grid: 'rgba(14,30,61,0.08)', axis: '#6E7891', faint: '#C3CEE2' };
export const SERIES = [C.blue, C.ochre, C.teal, C.brick];
const axis = { tick: { fill: C.axis, fontSize: 11.5, fontFamily: 'Instrument Sans' }, axisLine: false, tickLine: false };

export function Tip({ active, payload, label, unit = '', fmt }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="chart-tip">
      <b>{label ?? payload[0].payload.name}</b>
      {payload.filter((p) => p.value != null).map((p) => (
        <div className="row" key={p.dataKey + p.name}><span className="sw" style={{ background: p.color || p.fill }} />{p.name}<span className="v">{fmt ? fmt(p.value) : Number(p.value).toLocaleString('fr-FR')}{unit}</span></div>
      ))}
    </div>
  );
}
const legend = { wrapperStyle: { fontSize: 12.5, paddingTop: 6 }, iconType: 'square', iconSize: 10 };

/** Barres : series = [{key, name}] — une seule série → pas de légende */
export function Bars({ data, x, series, height = 260, unit, fmt, horizontal, stacked, refY, colorBy, yDomain }) {
  const multi = series.length > 1;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 12, left: horizontal ? 8 : -8, bottom: 0 }} barCategoryGap="22%" barGap={2}>
        <CartesianGrid stroke={C.grid} vertical={horizontal} horizontal={!horizontal} />
        {horizontal ? <><XAxis type="number" {...axis} domain={yDomain} /><YAxis type="category" dataKey={x} {...axis} width={130} /></>
          : <><XAxis dataKey={x} {...axis} interval={0} angle={data.length > 12 ? -35 : 0} textAnchor={data.length > 12 ? 'end' : 'middle'} height={data.length > 12 ? 52 : 28} /><YAxis {...axis} domain={yDomain} /></>}
        <Tooltip content={<Tip unit={unit} fmt={fmt} />} cursor={{ fill: 'rgba(14,30,61,0.05)' }} />
        {multi && <Legend {...legend} />}
        {refY != null && <ReferenceLine {...(horizontal ? { x: refY } : { y: refY })} stroke={C.brick} strokeDasharray="4 3" />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color || SERIES[i]} stackId={stacked ? 'a' : undefined} stroke="#FAF7F0" strokeWidth={stacked ? 1 : 0}
            radius={stacked ? (i === series.length - 1 ? (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0) : (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0])} maxBarSize={44}>
            {colorBy && data.map((d, j) => <Cell key={j} fill={colorBy(d) || s.color || SERIES[i]} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Lines({ data, x, series, height = 260, unit, fmt, area, yDomain, refY }) {
  const Chart = area ? AreaChart : LineChart;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <Chart data={data} margin={{ top: 8, right: 14, left: -8, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey={x} {...axis} />
        <YAxis {...axis} domain={yDomain} />
        <Tooltip content={<Tip unit={unit} fmt={fmt} />} cursor={{ stroke: C.navy, strokeWidth: 1, strokeDasharray: '3 3' }} />
        {series.length > 1 && <Legend {...legend} />}
        {refY != null && <ReferenceLine y={refY} stroke={C.brick} strokeDasharray="4 3" />}
        {series.map((s, i) => area
          ? <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color || SERIES[i]} fill={s.color || SERIES[i]} fillOpacity={0.12} strokeWidth={2} strokeDasharray={s.dash ? '5 4' : undefined} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#FAF7F0' }} connectNulls />
          : <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color || SERIES[i]} strokeWidth={2} strokeDasharray={s.dash ? '5 4' : undefined} dot={{ r: 4, strokeWidth: 2, stroke: '#FAF7F0', fill: s.color || SERIES[i] }} activeDot={{ r: 6, strokeWidth: 2, stroke: '#FAF7F0' }} connectNulls />)}
      </Chart>
    </ResponsiveContainer>
  );
}

// Barres réelles + ligne de prévision (même axe)
export function BarsAndLine({ data, x, bars, lines, height = 280, unit, fmt }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 14, left: -4, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey={x} {...axis} />
        <YAxis {...axis} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
        <Tooltip content={<Tip unit={unit} fmt={fmt} />} cursor={{ fill: 'rgba(14,30,61,0.05)' }} />
        <Legend {...legend} />
        {bars.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color || SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={30} />)}
        {lines.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color || SERIES[bars.length + i]} strokeWidth={2} strokeDasharray={s.dash ? '5 4' : undefined} dot={{ r: 4, stroke: '#FAF7F0', strokeWidth: 2, fill: s.color || SERIES[bars.length + i] }} connectNulls />)}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, nameKey = 'name', valueKey = 'value', height = 220, fmt }) {
  const total = data.reduce((s, d) => s + d[valueKey], 0);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      <div style={{ width: 180, height }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey={valueKey} nameKey={nameKey} innerRadius="62%" outerRadius="92%" stroke="#FAF7F0" strokeWidth={2} paddingAngle={1}>
              {data.map((d, i) => <Cell key={i} fill={d.color || SERIES[i % SERIES.length]} />)}
            </Pie>
            <Tooltip content={<Tip fmt={fmt} />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="legend" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
        {data.map((d, i) => <span key={i}><span className="sw" style={{ background: d.color || SERIES[i % SERIES.length] }} />{d[nameKey]} <b className="mono">{fmt ? fmt(d[valueKey]) : d[valueKey]}</b><span className="muted small">({Math.round((d[valueKey] / (total || 1)) * 100)}%)</span></span>)}
      </div>
    </div>
  );
}

export function Dots({ data, x, y, xName, yName, height = 280, refY }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 8, right: 14, left: -8, bottom: 8 }}>
        <CartesianGrid stroke={C.grid} />
        <XAxis type="number" dataKey={x} name={xName} {...axis} label={{ value: xName, position: 'insideBottom', offset: -4, fill: C.axis, fontSize: 11 }} allowDecimals={false} />
        <YAxis type="number" dataKey={y} name={yName} {...axis} domain={[0, 20]} />
        <ZAxis range={[48, 48]} />
        {refY != null && <ReferenceLine y={refY} stroke={C.brick} strokeDasharray="4 3" />}
        <Tooltip content={({ active, payload }) => active && payload && payload.length ? <div className="chart-tip"><div className="row">{xName}<span className="v">{payload[0].payload[x]}</span></div><div className="row">{yName}<span className="v">{payload[0].payload[y]}</span></div></div> : null} />
        <Scatter data={data} fill={C.blue} fillOpacity={0.55} stroke="#FAF7F0" strokeWidth={1} />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

export function MiniBars({ rows, max, fmt = (v) => v, color }) {
  const m = max || Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="mini-bars">
      {rows.map((r) => (
        <div className="mini-bar" key={r.label} title={`${r.label} : ${fmt(r.value)}`}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
          <div className="track"><div style={{ width: `${(r.value / m) * 100}%`, background: r.color || color }} /></div>
          <span className="v">{fmt(r.value)}</span>
        </div>
      ))}
    </div>
  );
}
