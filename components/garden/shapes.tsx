import type { GardenKind, Season } from '@/lib/garden/garden';

// The parts of the garden, each drawn from its stage (0 bare soil … 6 as big as it gets) and
// the season. Plain shapes with colours from garden.css, so both themes and every season
// come from one drawing. The ground is at y = 120 in a 160 × 140 box.

const G = 120;
type Drawing = { stage: number; season: Season };
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

function Bare() {
  return (
    <g>
      <ellipse className="gs-soil" cx="80" cy={G} rx="34" ry="7" />
      <path className="gs-line" d="M58 119 h10 M76 122 h12 M92 118 h9" />
    </g>
  );
}

function Sprout({ x = 80, h = 16 }: { x?: number; h?: number }) {
  return (
    <g>
      <path className="gs-stem" d={`M${x} ${G} v${-h}`} />
      <ellipse className="gs-leaf" cx={x - 7} cy={G - h} rx="7" ry="3.4" transform={`rotate(24 ${x - 7} ${G - h})`} />
      <ellipse className="gs-leaf" cx={x + 7} cy={G - h - 2} rx="7" ry="3.4" transform={`rotate(-24 ${x + 7} ${G - h - 2})`} />
    </g>
  );
}

/** An evergreen: it has something to show in every season. */
function StudyTree({ stage, season }: Drawing) {
  if (stage === 0) return <Bare />;
  if (stage === 1) return <Sprout />;
  const tiers = Math.min(5, stage);
  const w = 14 + stage * 6;
  const step = 15;
  return (
    <g>
      <rect className="gs-trunk" x={80 - 2 - stage / 2} y={G - 14} width={4 + stage} height="14" rx="1.5" />
      {upTo(tiers).map((i) => {
        const base = G - 10 - i * step;
        const half = w * (1 - i / (tiers + 1.4));
        return (
          <g key={i}>
            <path className={i % 2 ? 'gs-pine is-light' : 'gs-pine'} d={`M${80 - half} ${base} L80 ${base - 26} L${80 + half} ${base} Q80 ${base + 6} ${80 - half} ${base} Z`} />
            {season === 'winter' && <path className="gs-snow" d={`M${80 - half * 0.45} ${base - 13} L80 ${base - 27} L${80 + half * 0.45} ${base - 13} Q80 ${base - 8} ${80 - half * 0.45} ${base - 13} Z`} />}
          </g>
        );
      })}
      {stage === 6 && <circle className="gs-gold" cx="80" cy={G - 10 - (tiers - 1) * step - 28} r="4" />}
    </g>
  );
}

const CANOPY = [[80, 56, 20], [60, 66, 17], [100, 66, 17], [70, 42, 16], [92, 42, 16], [80, 30, 14]];

/** Blossom in spring, green in summer, red in autumn, bare with snow in winter. */
function SkillsTree({ stage, season }: Drawing) {
  if (stage === 0) return <Bare />;
  if (stage === 1) return <Sprout />;
  const size = 0.4 + stage * 0.1;
  const blobs = CANOPY.slice(0, stage);
  return (
    <g transform={`translate(80 ${G}) scale(${size}) translate(-80 ${-G})`}>
      <path className="gs-trunk" d={`M72 ${G} C76 96 74 84 77 62 L83 62 C86 84 84 96 88 ${G} Z`} />
      <path className="gs-branch" d="M79 84 Q66 74 58 60 M81 78 Q94 70 102 58 M80 68 Q74 52 70 40 M80 66 Q88 50 92 38" />
      {season === 'winter'
        ? <path className="gs-snowline" d="M60 61 Q68 72 78 81 M83 75 Q94 67 101 57 M72 41 Q75 51 79 62" />
        : blobs.map(([x, y, r], i) => <circle key={i} className={i % 2 ? 'gs-crown is-light' : 'gs-crown'} cx={x} cy={y} r={r} />)}
      {season === 'spring' && blobs.flatMap(([x, y, r], i) => upTo(4).map((k) => <circle key={`${i}-${k}`} className="gs-blossom" cx={x + Math.cos(k * 1.7 + i) * r * 0.6} cy={y + Math.sin(k * 1.7 + i) * r * 0.6} r="3" />))}
      {season === 'autumn' && upTo(stage).map((i) => <ellipse key={i} className="gs-crown is-light" cx={52 + i * 11} cy={G + 1 + (i % 2) * 4} rx="3.4" ry="1.8" />)}
    </g>
  );
}

function VegetablePatch({ stage, season }: Drawing) {
  const rows = stage === 0 ? 1 : Math.min(3, Math.ceil(stage / 2));
  const each = [0, 2, 4, 4, 5, 5, 6][stage];
  return (
    <g>
      {upTo(rows).map((r) => {
        const y = G + 6 - r * 21;
        const w = 122 - r * 14;
        const x = 80 - w / 2;
        return (
          <g key={r}>
            <rect className="gs-soil" x={x} y={y - 7} width={w} height="12" rx="6" />
            {season === 'winter' && <path className="gs-snow" d={`M${x + 6} ${y - 7} q${w / 4} -5 ${w / 2 - 6} 0 t${w / 2 - 6} 0 v3 h${12 - w} Z`} />}
            {upTo(each).map((i) => {
              const px = x + (w / (each + 1)) * (i + 1);
              if ((r + i) % 3 === 2 && stage > 2) return <g key={i}><circle className="gs-cabbage" cx={px} cy={y - 11} r="7" /><path className="gs-line" d={`M${px - 4} ${y - 12} q4 5 8 0`} /></g>;
              return (
                <g key={i}>
                  <path className="gs-stem" d={`M${px} ${y - 6} l-5 -11 M${px} ${y - 6} v-14 M${px} ${y - 6} l5 -11`} />
                  {stage > 1 && <ellipse className={(r + i) % 2 ? 'gs-carrot' : 'gs-beet'} cx={px} cy={y - 5} rx="3.6" ry="3" />}
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}

function FlowerBorder({ stage, season }: Drawing) {
  if (stage === 0) return <Bare />;
  const n = stage * 2 + 1;
  return (
    <g>
      <ellipse className="gs-soil" cx="80" cy={G + 2} rx={26 + stage * 7} ry="7" />
      {upTo(n).map((i) => {
        const x = 80 + (i - (n - 1) / 2) * (10 + (6 - stage) * 0.6);
        const h = 18 + stage * 4 + ((i * 7) % 5) * 4;
        return (
          <g key={i}>
            <path className="gs-stem" d={`M${x} ${G} Q${x + 2} ${G - h / 2} ${x} ${G - h}`} />
            <ellipse className="gs-leaf" cx={x + 4} cy={G - h * 0.45} rx="5" ry="2.4" transform={`rotate(-30 ${x + 4} ${G - h * 0.45})`} />
            {season === 'winter'
              ? <circle className="gs-snow" cx={x} cy={G - h} r="3.4" />
              : <g style={{ color: `var(--habit-${(i % 8) + 1})` }}>{upTo(5).map((k) => <circle key={k} fill="currentColor" cx={x + Math.cos(k * 1.257) * 4} cy={G - h + Math.sin(k * 1.257) * 4} r="3" />)}<circle className="gs-gold" cx={x} cy={G - h} r="2.2" /></g>}
          </g>
        );
      })}
    </g>
  );
}

/** x, width, height, how high it sits. */
const STONES = [[80, 40, 17, 0], [44, 26, 13, 0], [112, 30, 14, 0], [79, 31, 14, 16], [82, 23, 12, 29], [79, 16, 9, 40], [130, 18, 9, 0], [28, 16, 8, 0], [81, 10, 7, 48]];

function RockGarden({ stage, season }: Drawing) {
  if (stage === 0) return <Bare />;
  return (
    <g>
      <ellipse className="gs-gravel" cx="80" cy={G + 2} rx={26 + stage * 7} ry="8" />
      {STONES.slice(0, [0, 1, 2, 4, 5, 7, 9][stage]).map(([x, w, h, up], i) => (
        <g key={i}>
          <ellipse className={i % 2 ? 'gs-stone is-light' : 'gs-stone'} cx={x} cy={G - up - h / 2} rx={w / 2} ry={h / 2} />
          {season === 'winter' && <path className="gs-snow" d={`M${x - w * 0.36} ${G - up - h * 0.8} Q${x} ${G - up - h * 1.3} ${x + w * 0.36} ${G - up - h * 0.8} Q${x} ${G - up - h * 0.62} ${x - w * 0.36} ${G - up - h * 0.8} Z`} />}
        </g>
      ))}
      {stage > 2 && season !== 'winter' && <path className="gs-stem" d={`M58 ${G} l-3 -10 M58 ${G} v-13 M58 ${G} l3 -9 M100 ${G + 2} l-3 -9 M100 ${G + 2} l3 -11`} />}
    </g>
  );
}

function Meadow({ stage, season }: Drawing) {
  if (stage === 0) return <Bare />;
  const n = 3 + stage * 2;
  return (
    <g>
      {stage >= 4 && <g className="gs-bench"><rect x="50" y={G - 40} width="60" height="6" rx="2" /><rect x="50" y={G - 31} width="60" height="5" rx="2" /><rect x="46" y={G - 20} width="68" height="6" rx="2" /><rect x="52" y={G - 40} width="4" height="40" /><rect x="104" y={G - 40} width="4" height="40" /></g>}
      {stage >= 5 && <g><rect className="gs-book is-a" x="70" y={G - 25} width="20" height="5" rx="1" /><rect className="gs-book is-b" x="73" y={G - 30} width="16" height="5" rx="1" /></g>}
      {stage === 6 && <g><rect className="gs-trunk" x="131" y={G - 62} width="4" height="62" /><circle className="gs-glow" cx="133" cy={G - 66} r="14" /><circle className="gs-gold" cx="133" cy={G - 66} r="6" /></g>}
      {season === 'winter' && stage >= 4 && <rect className="gs-snow" x="48" y={G - 44} width="64" height="5" rx="2.5" />}
      {upTo(n).map((i) => {
        const x = 80 + (i - (n - 1) / 2) * (124 / Math.max(9, n));
        const h = 12 + ((i * 5) % 4) * 4;
        return (
          <g key={i}>
            <path className="gs-stem" d={`M${x} ${G + 4} l-4 ${-h * 0.7} M${x} ${G + 4} v${-h} M${x} ${G + 4} l4 ${-h * 0.7}`} />
            {i % 2 === 0 && season !== 'winter' && <g><circle className="gs-daisy" cx={x} cy={G + 4 - h} r="4.2" /><circle className="gs-gold" cx={x} cy={G + 4 - h} r="1.8" /></g>}
          </g>
        );
      })}
    </g>
  );
}

function HerbBed({ stage, season }: Drawing) {
  const n = [0, 1, 3, 4, 5, 6, 6][stage];
  const w = 60 + stage * 11;
  const x = 80 - w / 2;
  return (
    <g>
      {upTo(n).map((i) => {
        const px = x + (w / (n + 1)) * (i + 1);
        const h = 14 + stage * 4 + (i % 3) * 5;
        return i % 2
          ? <g key={i}>{upTo(Math.ceil(h / 9)).map((k) => <circle key={k} className={k % 2 ? 'gs-herb is-light' : 'gs-herb'} cx={px + (k % 2 ? 4 : -4)} cy={G - 22 - k * 7} r="7" />)}</g>
          : <g key={i}><path className="gs-stem" d={`M${px} ${G - 18} v${-h} M${px} ${G - 18} l-6 ${-h * 0.8} M${px} ${G - 18} l6 ${-h * 0.8}`} />{season === 'summer' && <circle className="gs-lavender" cx={px} cy={G - 19 - h} r="3" />}</g>;
      })}
      <rect className="gs-box" x={x} y={G - 20} width={w} height="24" rx="3" />
      <path className="gs-boxline" d={`M${x} ${G - 8} h${w}`} />
      {season === 'winter' && <rect className="gs-snow" x={x - 1} y={G - 24} width={w + 2} height="6" rx="3" />}
    </g>
  );
}

function Pond({ stage, season }: Drawing) {
  if (stage === 0) return <Bare />;
  const rx = 28 + stage * 7;
  const ry = 9 + stage * 2.4;
  const cy = G - ry / 2;
  const pads = [[0, 0.1], [-0.55, 0.25], [0.5, -0.3], [0.62, 0.35], [-0.3, -0.4], [0.15, 0.6]].slice(0, stage);
  return (
    <g>
      <ellipse className="gs-gravel" cx="80" cy={cy + 1} rx={rx + 5} ry={ry + 4} />
      <ellipse className="gs-water" cx="80" cy={cy} rx={rx} ry={ry} />
      <path className="gs-ripple" d={`M${80 - rx * 0.6} ${cy - ry * 0.35} q8 -3 16 0 M${80 + rx * 0.1} ${cy + ry * 0.55} q8 -3 16 0`} />
      {season !== 'winter' && pads.map(([dx, dy], i) => {
        const x = 80 + dx * rx;
        const y = cy + dy * ry;
        return <g key={i}><ellipse className="gs-pad" cx={x} cy={y} rx="8" ry="3.6" />{i % 2 === 0 && stage > 1 && <path className="gs-lotus" d={`M${x - 6} ${y - 2} Q${x - 5} ${y - 9} ${x} ${y - 3} Q${x} ${y - 13} ${x} ${y - 3} Q${x + 5} ${y - 9} ${x + 6} ${y - 2} Q${x} ${y + 1} ${x - 6} ${y - 2} Z`} />}</g>;
      })}
      {stage >= 4 && <path className="gs-stem" d={`M${80 - rx} ${cy + 2} v-30 M${84 - rx} ${cy + 4} v-24 M${76 + rx} ${cy + 2} v-28`} />}
      {stage >= 4 && <path className="gs-reed" d={`M${80 - rx} ${cy - 28} v-10 M${76 + rx} ${cy - 26} v-9`} />}
      {season === 'winter' && <path className="gs-snowline" d={`M${80 - rx * 0.4} ${cy} l12 -4 l10 5 M${80 + rx * 0.2} ${cy + 3} l10 -6`} />}
    </g>
  );
}

const DRAW: Record<GardenKind, (drawing: Drawing) => React.JSX.Element> = {
  habits: FlowerBorder, chores: VegetablePatch, study: StudyTree, skills: SkillsTree, workouts: RockGarden, reading: Meadow, meals: HerbBed, questions: Pond,
};

/** One part of the garden. Whatever holds it says what it is. */
export function AreaDrawing({ kind, stage, season }: Drawing & { kind: GardenKind }) {
  const Draw = DRAW[kind];
  return <svg className="gs" viewBox="0 0 160 140" aria-hidden><Draw stage={stage} season={season} /></svg>;
}
