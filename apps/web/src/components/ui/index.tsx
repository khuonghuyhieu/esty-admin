import type { ComponentPropsWithRef } from "react";
import styles from "./admin.module.css";

function classes(base: string, extra?: string) {
  return extra ? `${base} ${extra}` : base;
}

// React 19 passes ref through props. Leave type and form defaults to the browser.
export function Button({ className, ...props }: ComponentPropsWithRef<"button">) {
  return <button className={classes(styles.button, className)} {...props} />;
}

export function Input({ className, ...props }: ComponentPropsWithRef<"input">) {
  return <input className={classes(styles.field, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentPropsWithRef<"select">) {
  return <select className={classes(styles.field, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentPropsWithRef<"textarea">) {
  return <textarea className={classes(styles.field, className)} {...props} />;
}

export function Panel({ className, ...props }: ComponentPropsWithRef<"section">) {
  return <section className={classes(styles.panel, className)} {...props} />;
}

export function Table({ className, ...props }: ComponentPropsWithRef<"table">) {
  return <table className={classes(styles.table, className)} {...props} />;
}

type ScrollAreaProps = Omit<ComponentPropsWithRef<"div">, "role" | "tabIndex"> & { "aria-label": string };

export function ScrollArea({ className, ...props }: ScrollAreaProps) {
  return <div className={classes(styles.scroll, className)} role="region" tabIndex={0} {...props} />;
}

// Apply to each independent Admin tree, including any future portal host.
export const adminSurface = {
  onPointerDownCapture({ currentTarget }: React.PointerEvent<HTMLElement>) {
    currentTarget.dataset.pointer = "";
  },
  onKeyDownCapture({ currentTarget }: React.KeyboardEvent<HTMLElement>) {
    delete currentTarget.dataset.pointer;
  },
  onScrollCapture({ target }: React.UIEvent<HTMLElement>) {
    if (target instanceof HTMLElement) target.dataset.scrolling = "";
  },
  onScrollEndCapture({ target }: React.UIEvent<HTMLElement>) {
    if (target instanceof HTMLElement) delete target.dataset.scrolling;
  },
};
export const adminClass = styles.admin;
