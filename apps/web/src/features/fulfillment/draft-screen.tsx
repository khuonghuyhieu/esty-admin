"use client";

import { useAppSession } from "../app-session/session-provider";
import { SupplierOrders } from "./supplier-orders";
import styles from "./fulfillment.module.css";

export function DraftScreen({ onBack }: { onBack?: () => void }) {
  const { view, navigate } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Fulfillment is currently available to workspace Owners only.</p>;
  return <div className={styles.root}><SupplierOrders key={`${view.generation}:${view.me.workspace.id}`} generation={view.generation} onBack={onBack ?? (() => navigate("/fulfillment"))} /></div>;
}
