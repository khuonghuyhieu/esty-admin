import { rejectTemplate } from "./template-archive.ts";

type Attributes = Record<string, string>;
const entities: Record<string, string> = { amp: "&", apos: "'", quot: '"', lt: "<", gt: ">" };
const invalid = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u;
function decode(raw: string) {
  const value = raw.replace(/&(?:([a-z]+|#\d+|#x[\da-fA-F]+);)?/g, (_, key: string) => {
    if (!key) rejectTemplate();
    if (Object.hasOwn(entities, key)) return entities[key];
    if (!key.startsWith("#")) rejectTemplate();
    return String.fromCodePoint(Number(key.slice(1).replace(/^x/, "0x")));
  });
  if (invalid.test(value)) rejectTemplate();
  return value;
}

// Dedicated workers have no DOMParser. Accept only the ordinary OOXML subset;
// reject DTDs, processing instructions, CDATA and unknown entities, never expand them.
export function scanXml(bytes: Uint8Array, hooks: {
  open?: (name: string, attrs: Attributes, parent?: string) => void;
  close?: (name: string) => void;
  text?: (name: string, value: string) => void;
}) {
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const token = /<(\/?)([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)/y;
  const attribute = /\s+([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const end = /\s*(\/?)>/y;
  const stack: string[] = [];
  let root = "", at = 0;
  if (xml.startsWith("<?xml ")) {
    const stop = xml.indexOf("?>");
    if (stop < 0 || stop > 256 || xml.slice(1, stop).includes("<")) rejectTemplate();
    at = stop + 2;
  }
  while (at < xml.length) {
    if (xml[at] !== "<") {
      const next = xml.indexOf("<", at);
      const value = decode(xml.slice(at, next < 0 ? undefined : next));
      if (!stack.length && value.trim()) rejectTemplate();
      if (stack.length) hooks.text?.(stack[stack.length - 1].replace(/^.*:/, ""), value);
      at = next < 0 ? xml.length : next;
      continue;
    }
    token.lastIndex = at;
    const tag = token.exec(xml);
    if (!tag || tag[2].length > 128) rejectTemplate();
    const name = tag[2].replace(/^.*:/, ""), attrs: Attributes = Object.create(null);
    at = token.lastIndex;
    if (!tag[1]) {
      for (;;) {
        attribute.lastIndex = at;
        const match = attribute.exec(xml);
        if (!match) break;
        const key = match[1].startsWith("xmlns:") ? match[1] : match[1].replace(/^.*:/, "");
        if (key in attrs) rejectTemplate();
        attrs[key] = decode(match[2] ?? match[3]);
        at = attribute.lastIndex;
      }
    }
    end.lastIndex = at;
    const finish = end.exec(xml);
    if (!finish || (tag[1] && finish[1])) rejectTemplate();
    at = end.lastIndex;
    if (!tag[1]) {
      if (stack.length >= 64 || (!stack.length && root)) rejectTemplate();
      if (!stack.length) root = name;
      hooks.open?.(name, attrs, stack.at(-1)?.replace(/^.*:/, ""));
      stack.push(tag[2]);
    }
    if (tag[1] || finish[1]) {
      if (stack.pop() !== tag[2]) rejectTemplate();
      hooks.close?.(name);
    }
  }
  if (!root || stack.length) rejectTemplate();
  return root;
}
