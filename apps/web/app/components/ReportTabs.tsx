"use client";

import { useId, useRef, useState, type ReactNode } from "react";

export default function ReportTabs({ reports, records, recordsLabel = "Records" }: {
  reports: ReactNode;
  records: ReactNode;
  recordsLabel?: string;
}) {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const labels = ["Reports", recordsLabel];

  return (
    <div className="stack">
      <div className="view-switcher report-tabs" role="tablist" aria-label="Page views">
        {labels.map((label, index) => (
          <button key={label} type="button" role="tab" id={`${id}-tab-${index}`}
            aria-selected={index === selected} aria-controls={`${id}-panel-${index}`}
            tabIndex={index === selected ? 0 : -1} ref={(node) => { buttons.current[index] = node; }}
            onClick={() => setSelected(index)} onKeyDown={(event) => {
              const target = event.key === "Home" ? 0 : event.key === "End" ? 1
                : event.key === "ArrowLeft" || event.key === "ArrowRight" ? 1 - index : null;
              if (target === null) return;
              event.preventDefault();
              setSelected(target);
              buttons.current[target]?.focus();
            }}>
            {label}
          </button>
        ))}
      </div>
      {[reports, records].map((content, index) => (
        <div key={index} id={`${id}-panel-${index}`} role="tabpanel" aria-labelledby={`${id}-tab-${index}`}
          hidden={selected !== index} tabIndex={0}>
          {selected === index && content}
        </div>
      ))}
    </div>
  );
}
