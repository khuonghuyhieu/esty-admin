import { useState } from "react";
import { Button, Input, Table } from "@/components/ui";
import type { Definition } from "./supplier-setup";
import { lookupLabel, validField } from "./template-lookups";
import styles from "./template-mapping.module.css";

const examples = new Map(Object.entries({ sku: "POSTER-A3-BP", size: "A3", color: "Blue", variantId: "007",
  design: "https://example.com/design.png", mockup: "https://example.com/mockup.jpg", price: "12.50" }));
const pageSize = 10;
type Rows = Definition["lookups"][string];

export function LookupEditor({ name, fields, rows, change }: {
  name: string; fields: string[]; rows: Rows; change: (rows: Rows) => void;
}) {
  const [start, setStart] = useState(0);
  const end = Math.min(start + pageSize, rows.length);
  function add() {
    setStart(Math.floor(rows.length / pageSize) * pageSize);
    change([...rows, {}]);
  }
  function remove(index: number) {
    if (start && rows.length === start + 1) setStart(start - pageSize);
    change(rows.toSpliced(index, 1));
  }
  return <div className={styles.group} id={`lookup-${name}`} tabIndex={-1} role="group" aria-label={`${name} lookup`}>
    <Table regionLabel={`Matches for ${name}`} className={styles.entries} toolbar={<>
      <strong className={styles.heading}>{name === "sizes" ? "Matching values" : name}</strong>
      <Button type="button" disabled={rows.length >= 5000 || !fields.every(validField)} onClick={add}>Add row</Button>
    </>} pagination={rows.length > pageSize && <>
      <Button type="button" disabled={!start} onClick={() => setStart(start - pageSize)}>Previous</Button>
      <span>{start + 1}–{end} of {rows.length}</span>
      <Button type="button" disabled={end === rows.length} onClick={() => setStart(end)}>Next</Button>
    </>}>
      <thead><tr>{fields.map(key => <th key={key} scope="col">{lookupLabel(key)}</th>)}<th scope="col">Actions</th></tr></thead>
      <tbody>{rows.slice(start, end).map((row, offset) => {
        const index = start + offset;
        return <tr key={index}>{fields.map(key => <td key={key}>
          <Input aria-label={`${lookupLabel(key)} row ${index + 1}`} maxLength={2048} autoComplete="off" disabled={!validField(key)}
            placeholder={examples.get(key)} value={Object.hasOwn(row, key) ? row[key] : ""}
            onChange={event => change(rows.with(index, { ...row, [key]: event.target.value }))} />
        </td>)}<td><Button type="button" aria-label={`Delete row ${index + 1}`} onClick={() => remove(index)}>Delete</Button></td></tr>;
      })}</tbody>
    </Table>
  </div>;
}
