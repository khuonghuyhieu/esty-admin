import { Button } from "@/components/ui";
import { Icon } from "../application-preview/icon";
import layout from "./order-routing.module.css";

export function OrderBack({ disabled, onBack }: { disabled?: boolean; onBack: () => void }) {
  return <Button type="button" aria-label="Back to exports" title="Back to exports" className={layout.back}
    disabled={disabled} onClick={onBack}><Icon name="chevron" size={18} /></Button>;
}
