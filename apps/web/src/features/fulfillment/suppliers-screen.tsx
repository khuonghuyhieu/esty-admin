"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useState } from "react";
import { Panel, ScrollArea, Table } from "@/components/ui";
import type { components } from "@/lib/api/generated";
import { useAppSession } from "../app-session/session-provider";
import { useFulfillment } from "./shared";
import styles from "./fulfillment.module.css";

type Assignment = components["schemas"]["FulfillmentAssignment"];
type Supplier = { code: Assignment["supplier"]; name: string; href: `/suppliers/${Assignment["supplier"]}` };
const supportedSuppliers = [
  { code: "bp", name: "BurgerPrints", href: "/suppliers/bp" },
] as const satisfies readonly Supplier[];

function SupplierRow({ supplier, generation }: { supplier: Supplier; generation: string }) {
  const { navigate } = useAppSession();
  const { run, message } = useFulfillment(generation);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const load = useEffectEvent(() => { void run(client => client.readAssignment(supplier.code), setAssignment); });
  useEffect(() => { load(); }, []);
  return <tr>
    <th scope="row"><Link className={styles.supplierLink} href={supplier.href} prefetch={false} onNavigate={event => { event.preventDefault(); navigate(supplier.href); }}>{supplier.name}</Link></th>
    {assignment ? <>
      <td>{assignment.shopId ?? "Unassigned"}</td>
      <td>{assignment.enabled ? "Enabled" : "Disabled"}</td>
    </> : <td colSpan={2}><span role="status">{message ? "Assignment unavailable. Reload to try again." : "Loading assignment…"}</span></td>}
  </tr>;
}

export function SuppliersScreen() {
  const { view } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Only an Owner can view supplier settings.</p>;
  const { generation, me } = view;
  return <div className={styles.root}>
    <Panel>
      <ScrollArea aria-label="Supplier assignments">
        <Table className={styles.suppliers}>
          <caption>Supported suppliers</caption>
          <thead><tr><th scope="col">Supplier</th><th scope="col">Etsy shop ID</th><th scope="col">Status</th></tr></thead>
          <tbody>{supportedSuppliers.map(supplier => <SupplierRow key={`${generation}:${me.workspace.id}:${supplier.code}`} supplier={supplier} generation={generation} />)}</tbody>
        </Table>
      </ScrollArea>
    </Panel>
  </div>;
}
