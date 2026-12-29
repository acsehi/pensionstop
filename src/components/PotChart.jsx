import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';

const GBP = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
  notation: 'compact',
  maximumFractionDigits: 1,
});

const GBP_FULL = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
  maximumFractionDigits: 0,
});

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-age">Age {label}</p>
      {payload.map((entry) => (
        entry.value != null && (
          <p key={entry.dataKey} style={{ color: entry.color }}>
            {entry.name}: {GBP_FULL.format(entry.value)}
          </p>
        )
      ))}
    </div>
  );
}

export default function PotChart({ result, inputs }) {
  if (!result) return null;

  const {
    inflation,
    stopPotToday,
    targetSeries,
    currentSeries,
    includeStatePension,
    statePensionAge,
  } = result;

  const { currentAge, retirementAge } = inputs;

  // Nominal series: real × (1 + inflation)^(age - currentAge)
  const toNominal = (realPot, age) =>
    realPot === null ? null : Math.round(realPot * Math.pow(1 + inflation, age - currentAge));

  const targetRealMap = new Map(targetSeries.map((d) => [d.age, Math.round(d.pot)]));
  const currentRealMap = new Map(currentSeries.map((d) => [d.age, Math.round(d.pot)]));

  // Merge into single dataset keyed by age
  const ages = Array.from(new Set([...targetRealMap.keys(), ...currentRealMap.keys()])).sort((a, b) => a - b);

  const chartData = ages.map((age) => {
    const targetReal = targetRealMap.get(age) ?? null;
    const currentReal = currentRealMap.get(age) ?? null;
    return {
      age,
      targetReal,
      targetNominal: toNominal(targetReal, age),
      currentReal,
      currentNominal: toNominal(currentReal, age),
    };
  });

  const lastAge = ages[ages.length - 1];
  const showStatePensionLine =
    includeStatePension && statePensionAge > retirementAge && statePensionAge < lastAge;

  // Labels sit above the plot, one row each so close ages don't overlap, and extend towards the
  // middle of the chart so they aren't cut off at its edges.
  const lineLabel = (value, age, fill, row) => ({
    value,
    position: 'top',
    offset: 5 + row * 15,
    textAnchor: age > (currentAge + lastAge) / 2 ? 'end' : 'start',
    fontSize: 11,
    fill,
  });

  return (
    <div className="chart-section">
      <h3>Pot Size Over Time</h3>
      <p className="chart-subtitle">
        <span className="legend-item"><span className="legend-dot" style={{ background: '#2a52a4' }} /> Target – real (today's £)</span>
        {' · '}
        <span className="legend-item"><span className="legend-dot" style={{ background: '#7b9de0' }} /> Target – nominal (actual £)</span>
        {' · '}
        <span className="legend-item"><span className="legend-dot" style={{ background: '#00a878' }} /> Current pot – real</span>
        {' · '}
        <span className="legend-item"><span className="legend-dot" style={{ background: '#66d4b0' }} /> Current pot – nominal</span>
        {' · '}Stop at {GBP_FULL.format(stopPotToday)} today (today's £)
      </p>
      <ResponsiveContainer width="100%" height={340}>
        <LineChart data={chartData} margin={{ top: showStatePensionLine ? 35 : 20, right: 20, left: 10, bottom: 15 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e0e4ef" />
          <XAxis
            dataKey="age"
            label={{ value: 'Age', position: 'insideBottomRight', offset: -5, fontSize: 12 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            tickFormatter={(v) => GBP.format(v)}
            tick={{ fontSize: 11 }}
            width={65}
          />
          <Tooltip content={<CustomTooltip />} />
          <ReferenceLine x={retirementAge} stroke="#e05c2a" strokeDasharray="4 3" label={lineLabel(`Retire ${retirementAge}`, retirementAge, '#e05c2a', 0)} />
          {showStatePensionLine && (
            <ReferenceLine x={statePensionAge} stroke="#7b3fa0" strokeDasharray="4 3" label={lineLabel(`State Pension ${statePensionAge}`, statePensionAge, '#7b3fa0', 1)} />
          )}
          <Line type="monotone" dataKey="targetReal"    name="Target (today's £)"  stroke="#2a52a4" strokeWidth={2.5} dot={false} connectNulls={false} />
          <Line type="monotone" dataKey="targetNominal" name="Target (nominal £)"   stroke="#7b9de0" strokeWidth={1.5} strokeDasharray="5 3" dot={false} connectNulls={false} />
          <Line type="monotone" dataKey="currentReal"   name="Current (today's £)"  stroke="#00a878" strokeWidth={2}   strokeDasharray="6 3" dot={false} connectNulls={false} />
          <Line type="monotone" dataKey="currentNominal" name="Current (nominal £)" stroke="#66d4b0" strokeWidth={1.5} strokeDasharray="3 3" dot={false} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
