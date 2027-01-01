import { WhyTag } from '../components/ui'
import { WHY } from '../api'

const TESTS = [
  ['Little’s test', 'Looks at the whole table at once. It groups rows by which cells are empty and asks whether the groups have the same averages.', 'A small p-value means the gaps are not completely random. A large one is not proof that they are.'],
  ['Welch’s t and Kolmogorov-Smirnov', 'For number columns. Compares the rows with a gap to the rows without, first the average and then the whole shape.', 'The p-values are corrected for the number of tests with Holm’s method, so a wide table does not raise false alarms.'],
  ['Chi-square or Fisher', 'For text columns. Checks whether some values come with more gaps than others.', 'Rare values are grouped first, so a handful of rows cannot decide the result.'],
  ['Can a model guess the gap?', 'Trains a small model to predict whether the cell is empty. An AUC of 0.5 means it is guessing and 1.0 means it always knows.', 'Catches patterns that need two or more columns together.'],
  ['Hidden cells', 'Empties cells that are known, in the places where gaps are likely, fills them with each method and measures the error.', 'An error of 1 is what you get by always answering the average. Lower is better.'],
]
const FILLS = [
  ['Delete rows', 'Gaps by chance, and only a few', 'Throws away every good value in the row, and bends the data when the gaps have a pattern'],
  ['Median or most common', 'A quick start, or few gaps', 'Squeezes the data together and weakens links between columns'],
  ['Median with a gap flag', 'Predicting, when the gap itself means something', 'Averages are still wrong'],
  ['Write “Missing”', 'Text columns, and cells that are empty on purpose', 'Adds one more category'],
  ['Similar rows (KNN)', 'Values that alike rows share', 'Slow on big tables, and too smooth'],
  ['MICE', 'Gaps that follow other columns, and when you need true averages', 'Slower, and it cannot repair values that hide themselves'],
]
export default function Methods() {
  return (
    <div className="methods">
      <div className="head"><div><h1>Methods</h1><p>What GapLens does to your table, in plain words.</p></div></div>
      <section><h2>Reasons for a gap</h2><dl className="defs">{(['mcar', 'mar', 'mnar', 'rule'] as const).map((w) => <div key={w}><dt><WhyTag why={w} /><small>{WHY[w].says}</small></dt><dd>{WHY[w].means}</dd></div>)}</dl>
        <p className="note">“Follows other columns” and “hides its own value” can look exactly the same in a table. No test can tell them apart, because the values that would show it are the missing ones. GapLens says “hides its own value” only when you answered yes.</p></section>
      <section><h2>Tests</h2><dl className="defs">{TESTS.map(([a, b, c]) => <div key={a}><dt>{a}</dt><dd>{b}<small>{c}</small></dd></div>)}</dl></section>
      <section><h2>Ways to fill</h2><div className="table-wrap"><table className="grid"><thead><tr><th scope="col">Method</th><th scope="col">Good for</th><th scope="col">Watch out</th></tr></thead><tbody>{FILLS.map(([a, b, c]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td><td>{c}</td></tr>)}</tbody></table></div></section>
      <section><h2>How the models are compared</h2><p>The rows are cut into five parts. Four train the model and one tests it, five times over. The filling rules are learned from the four training parts only. If they saw the test rows too, the scores would be too good to be true. The p-values allow for the overlap between the five rounds (Nadeau and Bengio). A method is called better than the median only below 0.0125, which is 0.05 shared between four methods.</p></section>
    </div>
  )
}
