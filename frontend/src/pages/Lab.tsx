import LabView from '../components/LabView'

export default function Lab() {
  return (
    <>
      <div className="head"><div><h1>Lab</h1><p>Invented people with a known average income. Hide some answers and see which repair gets it right.</p></div></div>
      <LabView />
      <section className="plain"><h2>Things to try</h2>
        <ul className="try"><li><b>Choose “By chance” and delete rows.</b> The average hardly moves. You only lose data.</li><li><b>Choose “Follows other columns” and compare Median with MICE.</b> The median pulls everybody to one line. MICE uses age, so it finds the average and keeps the spread.</li><li><b>Choose “Hides its own value”.</b> Every repair misses, MICE too. This is why GapLens asks you about the reason before it runs.</li></ul></section>
    </>
  )
}
