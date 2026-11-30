import { useId } from "react";

export default function RecordDateFilter({ date, onChange }: { date: string; onChange: (date: string) => void }) {
  const id = useId();
  return (
    <div className="row wrap record-date-filter">
      <label htmlFor={id}>Date</label>
      <input className="input" id={id} type="date" value={date} onChange={(event) => onChange(event.target.value)} />
      {date && <button className="button" type="button" onClick={() => onChange("")}>Clear date</button>}
    </div>
  );
}
