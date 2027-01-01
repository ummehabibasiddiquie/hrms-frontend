import React, { useEffect, useState } from "react";
import { BookOpen, Calendar, FileText, Maximize2, MessageSquareText, Trash2, X } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "../../services/api";

export const SOP_CSS = `
.task-sop-html {
  font-family: Calibri, Carlito, "Segoe UI", sans-serif;
  color: #1e293b;
  font-size: 15px;
  line-height: 1.65;
}
.task-sop-html,
.task-sop-html *:not(img) {
  font-family: Calibri, Carlito, "Segoe UI", sans-serif !important;
}
.task-sop-html > *:first-child { margin-top: 0; }
.task-sop-html h1 {
  font-size: 1.4rem;
  font-weight: 750;
  letter-spacing: -0.03em;
  color: #0f172a;
  margin: 0 0 0.65rem;
  line-height: 1.25;
}
.task-sop-html h1:first-child {
  background: linear-gradient(135deg, #eff6ff 0%, #eef2ff 100%);
  border: 1px solid #dbeafe;
  border-radius: 12px;
  padding: 0.85rem 1rem;
  margin-bottom: 1rem;
}
.task-sop-html h2 {
  font-size: 1.05rem;
  font-weight: 700;
  color: #1e3a8a;
  margin: 1.35rem 0 0.5rem;
  padding: 0.4rem 0.7rem;
  background: #f8fafc;
  border-left: 4px solid #2563eb;
  border-radius: 0 8px 8px 0;
  line-height: 1.35;
}
.task-sop-html h3 {
  font-size: 0.98rem;
  font-weight: 700;
  color: #334155;
  margin: 1rem 0 0.35rem;
}
.task-sop-html h4, .task-sop-html h5, .task-sop-html h6 {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #64748b;
  margin: 0.9rem 0 0.3rem;
}
.task-sop-html p { margin: 0 0 0.7rem; color: #334155; }
.task-sop-html p.sop-lead {
  font-size: 1.02rem;
  color: #475569;
  background: #f8fafc;
  border-radius: 10px;
  padding: 0.7rem 0.85rem;
}
.task-sop-html ul {
  margin: 0 0 0.9rem;
  padding-left: 1.2rem;
  color: #334155;
}
.task-sop-html ul { list-style: disc; }
.task-sop-html ul ul { list-style: circle; margin: 0.2rem 0 0.3rem; }
.task-sop-html ol.sop-steps,
.task-sop-html ol {
  list-style: none;
  margin: 0.4rem 0 1rem;
  padding: 0;
  counter-reset: sop-step;
}
.task-sop-html ol > li {
  counter-increment: sop-step;
  position: relative;
  margin: 0 0 0.55rem;
  padding: 0.75rem 0.9rem 0.75rem 3.1rem;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.task-sop-html ol > li::before {
  content: counter(sop-step);
  position: absolute;
  left: 0.7rem;
  top: 0.7rem;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 999px;
  background: #2563eb;
  color: #fff;
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1.75rem;
  text-align: center;
}
.task-sop-html li > p { margin: 0.1rem 0; }
.task-sop-html strong, .task-sop-html b { font-weight: 650; color: inherit; }
.task-sop-html span[style] { line-height: inherit; }
.task-sop-html a { color: #1d4ed8; text-underline-offset: 2px; }
.task-sop-html hr { border: 0; border-top: 1px dashed #cbd5e1; margin: 1.2rem 0; }
.task-sop-html blockquote,
.task-sop-html .sop-callout {
  margin: 0.7rem 0 1rem;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #334155;
}
.task-sop-html .sop-note, .task-sop-html .sop-check { background: #fffbeb; border-color: #fde68a; }
.task-sop-html .sop-tip { background: #ecfdf5; border-color: #a7f3d0; }
.task-sop-html .sop-warning, .task-sop-html .sop-important { background: #fff1f2; border-color: #fecdd3; }
.task-sop-html .sop-table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  margin: 0.75rem 0 1.1rem;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  background: #fff;
  -webkit-overflow-scrolling: touch;
}
.task-sop-html table,
.task-sop-html table.sop-table {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  margin: 0;
  font-size: 0.82rem;
  line-height: 1.35;
}
.task-sop-html th,
.task-sop-html td {
  border: 1px solid #cbd5e1;
  padding: 0.45rem 0.6rem;
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
}
.task-sop-html th {
  background: #dbeafe;
  font-weight: 700;
  color: #1e3a8a;
  position: sticky;
  top: 0;
  z-index: 1;
}
.task-sop-html tbody tr:nth-child(even) td { background: #f8fafc; }
.task-sop-html tbody tr:hover td { background: #eff6ff; }
.task-sop-html td p,
.task-sop-html th p { margin: 0; }
.task-sop-html figure.sop-shot {
  margin: 0.7rem 0 1.1rem;
  padding: 0.45rem;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
}
.task-sop-html .sop-shot-label {
  display: inline-block;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #64748b;
  margin: 0.15rem 0.35rem 0.4rem;
}
.task-sop-html img, .task-sop-html .sop-shot img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 0;
  border-radius: 8px;
  background: #fff;
}
.task-sop-html p.sop-caption {
  font-size: 0.82rem;
  color: #64748b;
  margin: 0.35rem 0.35rem 0.15rem;
}
`;

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Wrap bare tables so wide Word tables scroll and keep borders (old drafts too). */
function stripNonCalibriFonts(html) {
  try {
    const doc = new DOMParser().parseFromString(`<div id="sop-font-root">${html}</div>`, "text/html");
    const root = doc.getElementById("sop-font-root");
    if (!root) return html;
    root.querySelectorAll("font").forEach((font) => {
      const span = doc.createElement("span");
      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });
    root.querySelectorAll("[style], [face]").forEach((node) => {
      if (node.hasAttribute("face")) node.removeAttribute("face");
      const style = node.getAttribute("style") || "";
      if (!style) return;
      const kept = style
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part && !/^font-family\s*:/i.test(part) && !/^font\s*:/i.test(part));
      if (kept.length) node.setAttribute("style", kept.join("; "));
      else node.removeAttribute("style");
    });
    return root.innerHTML;
  } catch {
    return html;
  }
}

export function prepareSopHtml(html) {
  if (!html) return "";
  const cleaned = stripNonCalibriFonts(String(html));
  return cleaned.replace(/<table\b[\s\S]*?<\/table>/gi, (table) => {
    if (/sop-table-wrap/i.test(table)) return table;
    return `<div class="sop-table-wrap">${table}</div>`;
  });
}

function slugifySopHeading(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "section";
}

function unwrapTableCallouts(root) {
  root.querySelectorAll("table p.sop-callout, table p.sop-check, table p.sop-note, table p.sop-tip, table p.sop-warning, table p.sop-important").forEach((node) => {
    const text = (node.textContent || "").trim();
    const plain = root.ownerDocument.createElement("p");
    plain.textContent = text;
    node.replaceWith(plain);
  });
}

function looksLikeRealTableHeader(text) {
  const lower = String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!lower) return false;
  if (/^[•\-*]/.test(lower)) return false;
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/.test(lower)) return false;
  return /date of revision|version no|description of change|process step|document title|terminology|abbreviation|definition|responsibility|remarks|no\. of pay|leaves earned|sequence of warning|number of days|created\/|reviewed by|approved by/.test(lower);
}

/** Page-break leftover rows were saved as <thead>; turn those blue "headers" back into normal rows. */
function demoteFalseTableHeaders(root) {
  root.querySelectorAll("table").forEach((table) => {
    const thead = table.querySelector("thead");
    if (!thead) return;
    const text = (thead.textContent || "").replace(/\s+/g, " ").trim();
    if (looksLikeRealTableHeader(text)) return;

    let tbody = table.querySelector("tbody");
    if (!tbody) {
      tbody = root.ownerDocument.createElement("tbody");
      table.appendChild(tbody);
    }
    [...thead.querySelectorAll("tr")].forEach((row) => {
      row.querySelectorAll("th").forEach((cell) => {
        const td = root.ownerDocument.createElement("td");
        td.innerHTML = cell.innerHTML;
        cell.replaceWith(td);
      });
      tbody.insertBefore(row, tbody.firstChild);
    });
    thead.remove();
  });
}

function collectFlowStepsFromNode(node) {
  const steps = [];
  if (!node || node.nodeType !== 1) return steps;
  if (/^H[12]$/i.test(node.tagName)) return steps;
  const push = (text) => {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length > 160) return;
    if (/^flow chart$/i.test(clean)) return;
    if (!steps.includes(clean)) steps.push(clean);
  };
  if (node.matches?.("table")) {
    const rows = [...node.querySelectorAll("tr")];
    const colCount = Math.max(...rows.map((row) => row.querySelectorAll("th,td").length), 0);
    if (colCount <= 1) {
      rows.forEach((row) => push(row.textContent));
    }
    return steps;
  }
  if (node.matches?.("ul,ol")) {
    [...node.children].forEach((li) => push(li.textContent));
    return steps;
  }
  if (node.matches?.("p")) {
    push(node.textContent);
    return steps;
  }
  if (node.matches?.("figure,img,div.sop-table-wrap")) return steps;
  node.querySelectorAll?.("li, p").forEach((el) => {
    if (el.closest("table") && el.closest("table").querySelectorAll("th,td").length > 2) return;
    push(el.textContent);
  });
  return steps;
}

function buildFlowHtml(doc, steps) {
  const wrap = doc.createElement("div");
  wrap.className = "sop-flow";
  steps.forEach((step, index) => {
    const box = doc.createElement("div");
    const lower = step.toLowerCase();
    box.className = `sop-flow-step${lower === "start" || lower === "end" ? " sop-flow-terminal" : ""}`;
    box.textContent = step;
    wrap.appendChild(box);
    if (index < steps.length - 1) {
      const arrow = doc.createElement("div");
      arrow.className = "sop-flow-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "↓";
      wrap.appendChild(arrow);
    }
  });
  return wrap;
}

/** Keep the original flow diagram image; only build text steps when no image exists. */
function enhanceOrgFlowDiagrams(root) {
  const headings = [...root.querySelectorAll("h1, h2")];
  headings.forEach((heading) => {
    const title = (heading.textContent || "").replace(/\s+/g, " ").trim();
    if (!/process flow|flow chart/i.test(title)) return;

    const blockNodes = [];
    let node = heading.nextSibling;
    while (node && !(node.nodeType === 1 && /^H[12]$/i.test(node.tagName))) {
      if (node.nodeType === 1) blockNodes.push(node);
      node = node.nextSibling;
    }

    const flowImages = [];
    blockNodes.forEach((el) => {
      if (el.matches?.("figure.sop-shot, img")) flowImages.push(el);
      el.querySelectorAll?.("figure.sop-shot, img").forEach((img) => flowImages.push(img));
    });

    // Prefer the real diagram image from the PDF/Word file.
    if (flowImages.length) {
      flowImages.forEach((el) => {
        let figure = el.closest?.("figure") || (el.matches?.("figure") ? el : null);
        let img = el.matches?.("img") ? el : figure?.querySelector?.("img");
        if (!figure && img) {
          figure = root.ownerDocument.createElement("figure");
          figure.className = "sop-shot sop-flow-shot";
          const label = root.ownerDocument.createElement("span");
          label.className = "sop-shot-label";
          label.textContent = "Process flow";
          img.parentNode?.insertBefore(figure, img);
          figure.appendChild(label);
          figure.appendChild(img);
        }
        if (!figure || !img) return;
        figure.classList.add("sop-flow-shot");
        const label = figure.querySelector(".sop-shot-label");
        if (label) label.textContent = "Process flow";
        img.removeAttribute("width");
        img.removeAttribute("height");
        img.style.width = "100%";
        img.style.maxWidth = "100%";
        img.style.height = "auto";
        img.setAttribute("loading", "eager");
        // Open the full diagram in a new tab when the text is still hard to read.
        if (!figure.querySelector("a.sop-flow-open") && img.getAttribute("src")) {
          const open = root.ownerDocument.createElement("a");
          open.className = "sop-flow-open";
          open.href = img.getAttribute("src");
          open.target = "_blank";
          open.rel = "noopener noreferrer";
          open.textContent = "Open larger diagram";
          figure.appendChild(open);
        }
      });
      // Drop stray empty paragraphs / junk letters around the diagram.
      blockNodes.forEach((el) => {
        if (el.matches?.("p") && !(el.textContent || "").trim()) el.remove();
        if (el.matches?.("p") && /^[a-z]$/i.test((el.textContent || "").trim())) el.remove();
      });
      return;
    }

    let steps = [];
    blockNodes.forEach((el) => {
      steps.push(...collectFlowStepsFromNode(el.matches?.("div.sop-table-wrap") ? el.querySelector("table") || el : el));
    });
    steps = steps.filter((step, index, all) => step && all.indexOf(step) === index);
    if (steps.length < 2) return;

    const flow = buildFlowHtml(root.ownerDocument, steps);
    blockNodes.forEach((el) => el.remove());
    if (heading.nextSibling) heading.parentNode.insertBefore(flow, heading.nextSibling);
    else heading.parentNode.appendChild(flow);
  });
}

function addOrgContentsIndex(root) {
  const headings = [...root.querySelectorAll("h1, h2")];
  if (!headings.length) return;
  const used = new Set();
  const sections = [];
  headings.forEach((heading, index) => {
    const label = (heading.textContent || "").replace(/\s+/g, " ").trim();
    if (!label) return;
    const lowered = label.toLowerCase();
    if (index === 0 && !/^\d+(\.\d+)*\.?\s+/.test(label) && !["document information", "revision history"].includes(lowered)) {
      return;
    }
    if (["contents", "content", "index", "table of contents"].includes(lowered)) return;
    let id = heading.getAttribute("id") || `sop-${slugifySopHeading(label)}`;
    let unique = id;
    let n = 2;
    while (used.has(unique)) {
      unique = `${id}-${n}`;
      n += 1;
    }
    used.add(unique);
    heading.setAttribute("id", unique);
    sections.push({ id: unique, label });
  });
  if (!sections.length) return;

  const itemsHtml = sections
    .map((section) => `<li><a href="#${section.id}">${escapeHtml(section.label)}</a></li>`)
    .join("");
  const tocHtml = `<h2 class="sop-index-title">Contents</h2><ul class="sop-toc">${itemsHtml}</ul>`;
  const existingToc = root.querySelector("ul.sop-toc");
  if (existingToc) {
    existingToc.outerHTML = `<ul class="sop-toc">${itemsHtml}</ul>`;
    return;
  }
  let insertBefore = null;
  for (const heading of headings) {
    const label = (heading.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (/^\d+(\.\d+)*\.?\s+/.test(label) || label === "introduction") {
      insertBefore = heading;
      break;
    }
  }
  const wrapper = root.ownerDocument.createElement("div");
  wrapper.innerHTML = tocHtml;
  const nodes = [...wrapper.childNodes];
  if (insertBefore?.parentNode) nodes.forEach((child) => insertBefore.parentNode.insertBefore(child, insertBefore));
  else nodes.forEach((child) => root.appendChild(child));
}

/** ORG SOP only: Contents links, clearer tables, and a proper Process Flow diagram. */
export function prepareOrgSopHtml(html) {
  if (!html) return "";
  const next = prepareSopHtml(html);
  if (typeof DOMParser === "undefined") return next;
  try {
    const parsed = new DOMParser().parseFromString(`<div id="sop-root">${next}</div>`, "text/html");
    const root = parsed.getElementById("sop-root");
    if (!root) return next;
    unwrapTableCallouts(root);
    demoteFalseTableHeaders(root);
    enhanceOrgFlowDiagrams(root);
    addOrgContentsIndex(root);
    root.querySelectorAll("h1, h2").forEach((heading) => {
      if (!/\bintroduction\b/i.test(heading.textContent || "")) return;
      const p = heading.nextElementSibling;
      if (p?.matches?.("p") && !p.classList.contains("sop-intro")) p.classList.add("sop-intro");
    });
    return root.innerHTML;
  } catch {
    return next;
  }
}

/** Extra CSS used only by Organization SOPs. */
export const ORG_SOP_CSS = `
.org-sop-html h1.sop-index-title,
.org-sop-html h2.sop-index-title {
  background: linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%);
  border: 1px solid #dbeafe;
  border-left: 4px solid #2563eb;
  border-radius: 12px;
  padding: 0.7rem 0.9rem;
  margin: 1.1rem 0 0.75rem;
}
.org-sop-html ul.sop-toc {
  list-style: none;
  margin: 0 0 1.2rem;
  padding: 0.55rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  counter-reset: sop-toc-step;
}
.org-sop-html ul.sop-toc > li {
  position: relative;
  margin: 0 0 0.35rem;
  padding: 0;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  font-weight: 600;
  overflow: hidden;
}
.org-sop-html ul.sop-toc > li > a {
  display: block;
  padding: 0.65rem 0.85rem 0.65rem 2.7rem;
  color: #1e3a8a;
  text-decoration: none;
}
.org-sop-html ul.sop-toc > li > a:hover { background: #eff6ff; color: #1d4ed8; }
.org-sop-html ul.sop-toc > li:last-child { margin-bottom: 0; }
.org-sop-html ul.sop-toc > li::before {
  content: counter(sop-toc-step);
  counter-increment: sop-toc-step;
  position: absolute;
  left: 0.65rem;
  top: 0.6rem;
  width: 1.55rem;
  height: 1.55rem;
  border-radius: 999px;
  background: #2563eb;
  color: #fff;
  font-size: 0.72rem;
  font-weight: 700;
  line-height: 1.55rem;
  text-align: center;
}
.org-sop-html h1[id],
.org-sop-html h2[id],
.org-sop-html h3[id] { scroll-margin-top: 1.25rem; }
.org-sop-html p.sop-intro {
  font-size: 1.02rem;
  color: #334155;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 0.85rem 1rem;
  margin: 0 0 1rem;
}
.org-sop-html .sop-table-wrap {
  position: relative;
  scrollbar-gutter: stable;
}
.org-sop-html .sop-table-wrap.is-scrollable {
  box-shadow: inset -18px 0 16px -16px rgba(37, 99, 235, 0.45);
}
.org-sop-html .sop-table-wrap.is-scrollable::after {
  content: "More columns →";
  pointer-events: none;
  position: absolute;
  top: 0.45rem;
  right: 0.45rem;
  z-index: 4;
  padding: 0.2rem 0.45rem;
  border-radius: 999px;
  background: #2563eb;
  color: #fff;
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.org-sop-html table,
.org-sop-html table.sop-table {
  width: 100%;
  table-layout: auto;
}
.org-sop-html th,
.org-sop-html td {
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
  min-width: 6.5rem;
}
.org-sop-html th:first-child,
.org-sop-html td:first-child {
  position: sticky;
  left: 0;
  z-index: 2;
  background: #fff;
  box-shadow: 6px 0 10px -8px rgba(15, 23, 42, 0.35);
  min-width: 8.5rem;
  max-width: 14rem;
}
.org-sop-html th:first-child { background: #dbeafe; z-index: 3; }
/* Keep body rows plain white in ORG SOPs — no blue/gray zebra striping. */
.org-sop-html tbody tr td,
.org-sop-html tbody tr:nth-child(even) td,
.org-sop-html tbody tr:nth-child(odd) td,
.org-sop-html tbody tr:nth-child(even) td:first-child,
.org-sop-html tbody tr:nth-child(odd) td:first-child {
  background: #fff;
}
.org-sop-html tbody tr:hover td,
.org-sop-html tbody tr:hover td:first-child {
  background: #f8fafc;
}
.org-sop-html .sop-flow {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  margin: 0.85rem 0 1.25rem;
  padding: 1rem 0.75rem;
  background: linear-gradient(180deg, #eff6ff 0%, #f8fafc 100%);
  border: 1px solid #dbeafe;
  border-radius: 16px;
}
.org-sop-html .sop-flow-step {
  width: min(100%, 28rem);
  text-align: center;
  padding: 0.75rem 1rem;
  background: #fff;
  border: 1px solid #93c5fd;
  border-radius: 12px;
  color: #1e3a8a;
  font-weight: 650;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}
.org-sop-html .sop-flow-step.sop-flow-terminal {
  background: #2563eb;
  border-color: #1d4ed8;
  color: #fff;
}
.org-sop-html .sop-flow-arrow {
  color: #2563eb;
  font-size: 1.1rem;
  font-weight: 700;
  line-height: 1;
  padding: 0.1rem 0;
}
.org-sop-html figure.sop-flow-shot {
  margin: 0.85rem -0.25rem 1.25rem;
  padding: 1.1rem 0.75rem 1.25rem;
  background: #f8fafc;
  border: 1px solid #dbeafe;
  border-radius: 16px;
  text-align: center;
}
.org-sop-html figure.sop-flow-shot .sop-shot-label {
  display: block;
  margin: 0 0 0.75rem;
  text-align: left;
}
.org-sop-html figure.sop-flow-shot img {
  display: block;
  margin: 0 auto;
  width: 100%;
  max-width: 100%;
  height: auto;
  min-height: 28rem;
  object-fit: contain;
  object-position: center top;
  background: #fff;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  cursor: zoom-in;
}
.org-sop-html figure.sop-flow-shot a.sop-flow-open {
  display: inline-flex;
  margin-top: 0.75rem;
  padding: 0.35rem 0.7rem;
  border-radius: 999px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1d4ed8;
  font-size: 0.72rem;
  font-weight: 700;
  text-decoration: none;
}
`;

/** Mark wide tables so the “More columns” hint only appears when needed. */
export function markScrollableSopTables(root) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll(".sop-table-wrap").forEach((wrap) => {
    const needsScroll = wrap.scrollWidth > wrap.clientWidth + 8;
    wrap.classList.toggle("is-scrollable", needsScroll);
  });
}

/** Scroll inside the SOP panel when an Index link is clicked. */
export function handleSopTocClick(event) {
  const link = event.target?.closest?.("a[href^='#']");
  if (!link) return;
  const href = link.getAttribute("href") || "";
  if (!href.startsWith("#") || href.length < 2) return;
  const root = event.currentTarget;
  const target = root.querySelector(href) || document.getElementById(href.slice(1));
  if (!target) return;
  event.preventDefault();
  const scroller = root.closest(".overflow-y-auto") || root;
  const rootTop = scroller.getBoundingClientRect().top;
  const targetTop = target.getBoundingClientRect().top;
  scroller.scrollTo({
    top: scroller.scrollTop + (targetTop - rootTop) - 24,
    behavior: "smooth",
  });
}

export function openSopFullView(sop, { draft = false, label: labelOverride, org = false } = {}) {
  const fileName = draft ? sop?.draft_file_name : sop?.original_file_name;
  const rawHtml = draft ? sop?.draft_html_body : sop?.html_body;
  const html = org ? prepareOrgSopHtml(rawHtml) : prepareSopHtml(rawHtml);
  const displayName = String(fileName || sop?.title || "")
    .replace(/\.docx$/i, "")
    .trim();
  const title = escapeHtml(displayName || (draft ? "Pending SOP (not approved)" : "Task SOP"));
  const label = escapeHtml(labelOverride || (draft ? "Pending SOP — not approved yet" : "Task SOP — approved"));
  const wrapBg = draft ? "#fffbeb" : "#fff";
  const wrapBorder = draft ? "#f59e0b" : "#e2e8f0";
  const page = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    :root { --sop-full-header-h: 4.75rem; }
    body { margin: 0; background: linear-gradient(180deg, ${draft ? "#fef3c7" : "#e0e7ff"} 0%, #f1f5f9 28%); color: #1e293b; }
    header {
      position: sticky;
      top: 0;
      background: #fff;
      border-bottom: 1px solid #e2e8f0;
      padding: 14px 28px;
      z-index: 50;
    }
    header p { margin: 0; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: ${draft ? "#b45309" : "#2563eb"}; font-weight: 700; }
    header h1 { margin: 4px 0 0; font-size: 20px; font-family: Calibri, Carlito, "Segoe UI", sans-serif; font-weight: 700; color: #0f172a; }
    .wrap { max-width: min(1100px, 96vw); margin: 24px auto; background: ${wrapBg}; padding: 28px 32px; border: 1px solid ${wrapBorder}; border-radius: 16px; box-shadow: 0 10px 30px rgba(15,23,42,.06); overflow: visible; }
    ${SOP_CSS}
    ${org ? ORG_SOP_CSS : ""}
    /* Keep sticky table chrome under the page header, not over it. */
    .task-sop-html th { top: var(--sop-full-header-h); z-index: 2; }
    .org-sop-html th:first-child { z-index: 3; }
    .org-sop-html td:first-child { z-index: 1; }
    .task-sop-html h1[id],
    .task-sop-html h2[id],
    .task-sop-html h3[id],
    .org-sop-html h1[id],
    .org-sop-html h2[id],
    .org-sop-html h3[id] {
      scroll-margin-top: calc(var(--sop-full-header-h) + 12px);
    }
  </style>
</head>
<body>
  <header id="sop-full-header">
    <p>${label}</p>
    <h1>${title}</h1>
  </header>
  <article class="task-sop-html ${org ? "org-sop-html" : ""} wrap" id="sop-article">${html || ""}</article>
  <script>
    (function () {
      var header = document.getElementById("sop-full-header");
      function syncHeaderHeight() {
        if (!header) return;
        document.documentElement.style.setProperty(
          "--sop-full-header-h",
          Math.ceil(header.getBoundingClientRect().height) + "px"
        );
      }
      syncHeaderHeight();
      window.addEventListener("resize", syncHeaderHeight);

      document.getElementById("sop-article")?.addEventListener("click", function (event) {
        var link = event.target.closest && event.target.closest("a[href^='#']");
        if (!link) return;
        var id = (link.getAttribute("href") || "").slice(1);
        var target = id && document.getElementById(id);
        if (!target) return;
        event.preventDefault();
        syncHeaderHeight();
        var offset = (header ? header.offsetHeight : 0) + 12;
        var top = target.getBoundingClientRect().top + window.pageYOffset - offset;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      });
    })();
  </script>
</body>
</html>`;
  const blob = new Blob([page], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const tab = window.open(url, "_blank", "noopener,noreferrer");
  if (!tab) {
    URL.revokeObjectURL(url);
    toast.error("Allow pop-ups to open the SOP in a new tab");
    return;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function FeedbackHistoryModal({
  open,
  onClose,
  feedback = [],
  projectName = "",
  taskName = "",
  onDelete,
  deletingId,
}) {
  if (!open) return null;
  const contextLabel = [projectName, taskName].filter(Boolean).join(" · ");
  return (
    <div
      className="fixed inset-0 z-[90] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-amber-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-4 h-4 text-amber-700" />
            </div>
            <div className="min-w-0 text-left">
              <h4 className="text-sm font-bold text-slate-800 truncate">Updates &amp; Feedback</h4>
              {contextLabel && (
                <p className="text-xs font-semibold text-amber-900 truncate" title={contextLabel}>
                  {contextLabel}
                </p>
              )}
              <p className="text-[11px] text-slate-500">
                {feedback.length} update{feedback.length === 1 ? "" : "s"} · Newest first
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
            aria-label="Close updates and feedback"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {feedback.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No updates or client feedback added for this task yet.
            </p>
          ) : (
            feedback.map((item, idx) => (
              <div
                key={item.feedback_id}
                className={`rounded-xl border px-4 py-3 text-left space-y-1.5 ${
                  idx === 0
                    ? "border-amber-300 bg-amber-50/80"
                    : "border-slate-200 bg-slate-50/80"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                        idx === 0
                          ? "bg-amber-600 text-white"
                          : "bg-slate-200 text-slate-800"
                      }`}
                    >
                      <Calendar className="w-3 h-3" />
                      {item.feedback_date_label || item.feedback_date}
                    </span>
                    {idx === 0 && (
                      <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded shrink-0">
                        Latest
                      </span>
                    )}
                    {item.feedback_heading ? (
                      <span className="text-sm font-bold text-slate-900 break-words min-w-0">
                        {item.feedback_heading}
                      </span>
                    ) : null}
                    {item.created_by_name && (
                      <span className="text-[11px] text-slate-500">
                        Added by {item.created_by_name}
                      </span>
                    )}
                  </div>
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => onDelete(item)}
                      disabled={deletingId === item.feedback_id}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {deletingId === item.feedback_id ? "…" : "Delete"}
                    </button>
                  )}
                </div>
                <p className="text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                  {item.feedback_text}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end px-5 py-3 border-t border-slate-200 bg-slate-50/80">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function SopNoticeModal({ notice, onAck, feedback = [], taskInfo = null }) {
  const [showAllFeedback, setShowAllFeedback] = useState(false);
  if (!notice?.show || (!notice.items?.length && !notice.latest_feedback)) return null;
  const item = notice.items?.[0] || null;
  const fb = notice.latest_feedback || null;
  const allFeedback = feedback.length > 0 ? feedback : fb ? [fb] : [];

  return (
    <>
      <div
        className="fixed inset-0 z-[80] bg-slate-900/40 flex items-center justify-center p-4"
        onClick={onAck}
      >
        <div
          className="bg-white rounded-xl shadow-xl max-w-lg w-full p-5 text-left"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-base font-bold text-slate-800">
            {item
              ? item.kind === "new"
                ? "New SOP"
                : "SOP updated"
              : "Important Update & Feedback"}
          </p>
          {item && (
            <p className="text-sm text-slate-700 mt-2">
              {item.kind === "new"
                ? `New SOP is added${item.date ? ` on ${item.date}` : ""}. Please read it carefully.`
                : `SOP is updated${item.date ? ` on ${item.date}` : ""}. Please read it carefully.`}
            </p>
          )}
          {fb && (
            <div className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 text-white text-[11px] font-bold shrink-0">
                  <Calendar className="w-3 h-3" />
                  Feedback · {fb.feedback_date_label || fb.feedback_date}
                </span>
                {fb.feedback_heading ? (
                  <span className="text-sm font-bold text-slate-900 break-words min-w-0">
                    {fb.feedback_heading}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-900">
                    Client Feedback / Update
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-800 whitespace-pre-wrap break-words max-h-44 overflow-y-auto leading-relaxed">
                {fb.feedback_text}
              </p>
              <p className="text-xs font-bold text-amber-900 pt-1">
                Please read the Updates &amp; Feedback section carefully.
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 mt-5">
            {allFeedback.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAllFeedback(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                View all feedback ({allFeedback.length})
              </button>
            )}
            <button
              type="button"
              onClick={onAck}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              OK
            </button>
          </div>
        </div>
      </div>
      <FeedbackHistoryModal
        open={showAllFeedback}
        onClose={() => setShowAllFeedback(false)}
        feedback={allFeedback}
        projectName={taskInfo?.project_name}
        taskName={taskInfo?.task_name}
      />
    </>
  );
}

export default function TaskSopViewer({ taskId, userId, className = "" }) {
  const [sop, setSop] = useState(null);
  const [feedback, setFeedback] = useState([]);
  const [taskInfo, setTaskInfo] = useState(null);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!taskId || !userId) {
      setSop(null);
      setFeedback([]);
      setTaskInfo(null);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    api
      .post("/task_sop/get", { logged_in_user_id: userId, task_id: taskId })
      .then((res) => {
        if (!cancelled) {
          setSop(res.data?.data?.sop || null);
          setFeedback(res.data?.data?.feedback || []);
          setTaskInfo(res.data?.data?.task_info || null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSop(null);
          setFeedback([]);
          setTaskInfo(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [taskId, userId]);

  return (
    <div className={`h-full min-h-0 flex flex-col bg-gradient-to-b from-indigo-50 to-slate-100 ${className}`}>
      <style>{SOP_CSS}</style>
      <div className="shrink-0 flex items-center gap-2 px-4 py-2.5 border-b border-indigo-100 bg-white/90">
        <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-700">How to do this task</p>
          {(sop?.original_file_name || sop?.draft_file_name) && (
            <p className="text-sm font-semibold text-slate-800 truncate">
              {String(sop.original_file_name || sop.draft_file_name).replace(/\.docx$/i, "")}
            </p>
          )}
        </div>
        {feedback.length > 0 && (
          <button
            type="button"
            onClick={() => setFeedbackModalOpen(true)}
            className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            title="Open all date-wise updates & feedback"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            Feedback ({feedback.length})
          </button>
        )}
        {sop?.html_body && (
          <button
            type="button"
            onClick={() => openSopFullView(sop)}
            className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            title="Open full SOP in a new tab"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Full view
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
        {loading && <p className="text-sm text-slate-500">Loading SOP…</p>}
        {!loading && !taskId && (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-500">
            <FileText className="w-8 h-8 mb-2 text-slate-300" />
            <p className="text-sm">Select a task to read its SOP here.</p>
          </div>
        )}
        {!loading && taskId && feedback.length > 0 && (
          <div className="mx-auto max-w-[40rem] rounded-xl border border-amber-300 bg-amber-50/90 text-left shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-amber-100/60">
              <span className="inline-flex items-center gap-1.5 min-w-0 text-[11px] font-bold uppercase tracking-wide text-amber-900">
                <MessageSquareText className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                Updates &amp; Feedback ({feedback.length})
              </span>
              <button
                type="button"
                onClick={() => setFeedbackModalOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 underline hover:text-amber-700"
              >
                <Maximize2 className="w-3 h-3" />
                Full view
              </button>
            </div>
            {/* Independent, balanced scroller so both feedback and the SOP below stay readable */}
            <div className="max-h-40 overflow-y-auto px-3 py-2 space-y-2">
              {feedback.map((item, idx) => (
                <div
                  key={item.feedback_id}
                  className={`rounded-lg border px-2.5 py-1.5 ${
                    idx === 0
                      ? "border-amber-400 border-l-4 border-l-amber-500 bg-amber-100/80"
                      : "border-amber-200 bg-amber-50/60"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        idx === 0 ? "bg-amber-600 text-white" : "bg-amber-200 text-amber-900"
                      }`}
                    >
                      <Calendar className="w-2.5 h-2.5" />
                      {item.feedback_date_label || item.feedback_date}
                    </span>
                    {idx === 0 && (
                      <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 shrink-0">Latest</span>
                    )}
                    {item.feedback_heading ? (
                      <span className="text-[13px] font-bold text-slate-900 break-words min-w-0">
                        {item.feedback_heading}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[13px] text-slate-800 whitespace-pre-wrap break-words leading-snug mt-1">
                    {item.feedback_text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
        {!loading && taskId && !sop && feedback.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-500">
            <FileText className="w-8 h-8 mb-2 text-slate-300" />
            <p className="text-sm">No SOP for this task yet.</p>
          </div>
        )}
        {!loading && sop && sop.has_draft && (
          <div className="mx-auto max-w-[40rem] rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-left">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
              {sop.has_approved ? "Pending SOP changes" : "Draft — waiting for approval"}
            </p>
            <p className="text-sm text-amber-900 mt-1">
              {sop.has_approved
                ? "There are changes in this SOP that are not approved yet. Follow the approved steps in the white section. For any query about the yellow (pending) part, contact your team leader."
                : "This SOP is not approved yet, so it is not live. Contact your team leader before you follow these steps."}
            </p>
            {sop.draft_change_note && (
              <p className="text-xs text-amber-800 mt-2">Note: {sop.draft_change_note}</p>
            )}
          </div>
        )}
        {!loading && sop && sop.has_approved && (
          <article
            className="task-sop-html mx-auto max-w-[40rem] bg-white shadow-md border border-slate-200 rounded-2xl px-6 py-6"
            dangerouslySetInnerHTML={{ __html: prepareSopHtml(sop.html_body || "") }}
          />
        )}
        {!loading && sop && sop.has_draft && (
          <div className="mx-auto max-w-[40rem]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Not approved yet</p>
              {sop.draft_html_body && (
                <button
                  type="button"
                  onClick={() => openSopFullView(sop, { draft: true })}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-50"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Full pending view
                </button>
              )}
            </div>
            <article
              className="task-sop-html bg-amber-50 shadow-md border-2 border-dashed border-amber-400 rounded-2xl px-6 py-6"
              dangerouslySetInnerHTML={{ __html: prepareSopHtml(sop.draft_html_body || "") }}
            />
          </div>
        )}
        {!loading && sop && !sop.has_approved && !sop.has_draft && feedback.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-500">
            <FileText className="w-8 h-8 mb-2 text-slate-300" />
            <p className="text-sm">No SOP for this task yet.</p>
          </div>
        )}
      </div>
      <FeedbackHistoryModal
        open={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
        feedback={feedback}
        projectName={taskInfo?.project_name}
        taskName={taskInfo?.task_name}
      />
    </div>
  );
}
