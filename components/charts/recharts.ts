// The parts of recharts the site draws with, and the only file that imports it. Chart.tsx loads
// this when the first chart is shown. Nothing of a page's own may be added here: with only the
// library inside, the bundler makes the same file for every page, so a phone downloads it once.
// (Loaded page by page, it was bundled together with each page's code: eight copies of 370 KB.)
export {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';
