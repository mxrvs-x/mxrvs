import type { ReactNode } from "react";

export default function RecordsTable({ label, columns, children }: {
  label: string; columns: string[]; children: ReactNode;
}) {
  return (
    <div className="records-table-scroll" role="region" tabIndex={0} aria-label={label}>
      <table className="records-table" aria-label={label}>
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
