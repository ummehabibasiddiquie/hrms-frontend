import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mark } from "@tiptap/core";
import { DOMParser as ProseMirrorDOMParser } from "@tiptap/pm/model";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  List,
  ListOrdered,
  Heading1,
  Heading2,
  Link2,
  ImagePlus,
  Table as TableIcon,
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  AlertTriangle,
  Lightbulb,
  StickyNote,
  ChevronDown,
} from "lucide-react";
import { toast } from "react-hot-toast";
import api from "../../../../services/api";
import { SOP_CSS } from "../../../common/TaskSopViewer";

const EMPTY_DOC = "<p></p>";

const THEME_COLORS = [
  "#ffffff", "#000000", "#e7e6e6", "#44546a", "#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#5b9bd5", "#70ad47",
  "#f2f2f2", "#7f7f7f", "#d0cece", "#d6dce4", "#d9e2f3", "#fbe5d6", "#ededed", "#fff2cc", "#deebf7", "#e2efda",
  "#d9d9d9", "#595959", "#aeaaaa", "#adb9ca", "#b4c6e7", "#f8cbad", "#dbdbdb", "#ffe699", "#bdd7ee", "#c6e0b4",
  "#bfbfbf", "#3f3f3f", "#757070", "#8496b0", "#8eaadb", "#f4b183", "#c9c9c9", "#ffd966", "#9dc3e6", "#a9d08e",
  "#a6a6a6", "#262626", "#3a3838", "#323f4f", "#2f5496", "#c45911", "#7b7b7b", "#bf8f00", "#2e75b6", "#548235",
  "#7f7f7f", "#0d0d0d", "#161616", "#222a35", "#1f3864", "#833c0c", "#525252", "#7f6000", "#1f4e79", "#375623",
];

const STANDARD_COLORS = [
  "#c00000", "#ff0000", "#ffc000", "#ffff00", "#92d050", "#00b050", "#00b0f0", "#0070c0", "#002060", "#7030a0",
];

const FONT_SIZES = ["8", "9", "10", "11", "12", "14", "16", "18", "20", "22", "24", "26", "28", "36", "48", "72"];

const TextStyle = Mark.create({
  name: "textStyle",
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.style?.color || null,
      },
      fontSize: {
        default: null,
        parseHTML: (element) => element.style?.fontSize || null,
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span",
        getAttrs: (element) => {
          if (!(element instanceof HTMLElement)) return false;
          if (!element.style?.color && !element.style?.fontSize) return false;
          return null;
        },
      },
    ];
  },
  renderHTML({ mark }) {
    const styles = [];
    if (mark.attrs.color) styles.push(`color: ${mark.attrs.color}`);
    if (mark.attrs.fontSize) styles.push(`font-size: ${mark.attrs.fontSize}`);
    if (!styles.length) return ["span", 0];
    return ["span", { style: styles.join("; ") }, 0];
  },
  addCommands() {
    return {
      setTextColor:
        (color) =>
        ({ commands }) =>
          commands.setMark(this.name, { color: color || null }),
      setFontSize:
        (fontSize) =>
        ({ commands }) =>
          commands.setMark(this.name, { fontSize: fontSize || null }),
    };
  },
});

function stripPastedFonts(html) {
  try {
    const doc = new DOMParser().parseFromString(`<div id="sop-paste-root">${html || ""}</div>`, "text/html");
    const root = doc.getElementById("sop-paste-root");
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

function hexToBytes(hex) {
  const clean = String(hex || "").replace(/[^0-9a-fA-F]/g, "");
  const length = clean.length - (clean.length % 2);
  const bytes = new Uint8Array(length / 2);
  for (let i = 0; i < length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
}

function imageTypeFromBytes(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return "image/gif";
  }
  return null;
}

/** Read screenshots embedded in the RTF that Word puts on the clipboard. */
export function extractRtfImages(rtf) {
  const source = String(rtf || "");
  if (!source.includes("\\pict")) return [];

  const images = [];
  const stack = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      if (source[i + 1] === "\\" || source[i + 1] === "{" || source[i + 1] === "}") {
        i += 2;
        continue;
      }
      const word = source.slice(i + 1).match(/^[a-zA-Z]+/);
      if (word && stack.length) {
        if (word[0] === "shppict") stack[stack.length - 1].shppict = true;
        if (word[0] === "nonshppict") stack[stack.length - 1].nonshppict = true;
      }
      i += 1;
      continue;
    }
    if (ch === "{") {
      stack.push({ start: i, shppict: false, nonshppict: false, pict: source.startsWith("\\pict", i + 1) });
      i += 1;
      continue;
    }
    if (ch === "}") {
      const group = stack.pop();
      if (group?.pict) {
        const insideNonshppict = stack.some((item) => item.nonshppict) || group.nonshppict;
        const hasShppict = source.includes("\\shppict");
        const insideShppict = stack.some((item) => item.shppict) || group.shppict;
        if (!(hasShppict && insideNonshppict && !insideShppict)) {
          const body = source.slice(group.start, i + 1);
          let type = null;
          if (/\\pngblip\b/.test(body)) type = "image/png";
          else if (/\\jpegblip\b/.test(body)) type = "image/jpeg";
          const hex = body
            .replace(/\\'[0-9a-fA-F]{2}/g, "")
            .replace(/\\[a-zA-Z]+-?\d* ?/g, "")
            .replace(/[{}]/g, "")
            .replace(/[^0-9a-fA-F]/g, "");
          if (type && hex.length >= 16) {
            const bytes = hexToBytes(hex);
            const detected = imageTypeFromBytes(bytes) || type;
            images.push({ bytes, type: detected });
          } else {
            images.push(null);
          }
        }
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  return images;
}

function dataUriToFile(src, index) {
  const match = String(src || "").match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) return null;
  const type = match[1] || "image/png";
  if (!type.startsWith("image/")) return null;
  try {
    let bytes;
    if (match[2]) {
      const binary = atob(match[3].replace(/\s/g, ""));
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(match[3]));
    }
    const ext = type.split("/")[1] || "png";
    return new File([bytes], `pasted-screenshot-${index + 1}.${ext}`, { type });
  } catch {
    return null;
  }
}

function needsUploadedImage(src) {
  const value = String(src || "").trim().toLowerCase();
  if (!value) return true;
  if (value.startsWith("data:")) return true;
  if (value.startsWith("file:")) return true;
  if (value.startsWith("blob:")) return true;
  if (/^[a-z]:[\\/]/i.test(value)) return true;
  return false;
}

function pastedHtmlHasText(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
  return Boolean((doc.body.textContent || "").replace(/\u00a0/g, " ").trim());
}

function ToolbarBtn({ active, disabled, onClick, title, children }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex items-center justify-center w-7 h-7 rounded-[3px] text-[#333] transition-colors ${
        active ? "bg-[#d0d0d0]" : "hover:bg-[#e6e6e6]"
      } disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function useCloseOnOutside(open, refs, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const list = Array.isArray(refs) ? refs : [refs];
    const onDown = (event) => {
      if (list.some((ref) => ref.current?.contains(event.target))) return;
      onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, refs, onClose]);
}

function menuPosition(anchor, width, height) {
  const rect = anchor.getBoundingClientRect();
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const spaceBelow = window.innerHeight - rect.bottom;
  const openUp = spaceBelow < height + 12 && rect.top > height + 12;
  return {
    left,
    top: openUp ? rect.top - height - 4 : rect.bottom + 4,
  };
}

function FontSizeControl({ editor, disabled }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const boxRef = useRef(null);
  const menuRef = useRef(null);
  useCloseOnOutside(open, [boxRef, menuRef], () => setOpen(false));
  const current = editor.getAttributes("textStyle").fontSize || "";
  const shown = current ? String(parseInt(current, 10) || 15) : "15";

  const applySize = (size) => {
    editor.chain().focus().setFontSize(size ? `${size}px` : null).run();
    setOpen(false);
  };

  const toggle = () => {
    if (!boxRef.current) return;
    setPos(menuPosition(boxRef.current, 72, 224));
    setOpen((v) => !v);
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        title="Font size"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        className="inline-flex items-center h-7 min-w-[52px] px-1.5 rounded-[3px] border border-[#c6c6c6] bg-white text-[12px] text-[#222] hover:bg-[#f3f3f3] disabled:opacity-40"
      >
        <span className="flex-1 text-left tabular-nums">{shown}</span>
        <ChevronDown className="w-3 h-3 text-[#666]" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="fixed z-[90] w-[72px] max-h-56 overflow-y-auto border border-[#c6c6c6] bg-white shadow-lg"
              style={{ left: pos.left, top: pos.top }}
            >
              {FONT_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applySize(size)}
                  className={`block w-full px-2 py-0.5 text-left text-[12px] hover:bg-[#d4e8fb] ${
                    shown === size ? "bg-[#cce4f7]" : ""
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

function FontColorControl({ editor, disabled }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const boxRef = useRef(null);
  const menuRef = useRef(null);
  const moreRef = useRef(null);
  useCloseOnOutside(open, [boxRef, menuRef], () => setOpen(false));
  const current = editor.getAttributes("textStyle").color || "#000000";
  const bar = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(current) ? current : "#000000";

  const applyColor = (color) => {
    editor.chain().focus().setTextColor(color || null).run();
    setOpen(false);
  };

  const toggle = () => {
    if (!boxRef.current) return;
    setPos(menuPosition(boxRef.current, 214, 250));
    setOpen((v) => !v);
  };

  return (
    <div ref={boxRef} className="relative inline-flex items-stretch">
      <button
        type="button"
        title="Font color"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => applyColor(bar)}
        className="inline-flex flex-col items-center justify-center w-7 h-7 rounded-l-[3px] hover:bg-[#e6e6e6] disabled:opacity-40"
      >
        <span className="text-[13px] font-semibold leading-none text-[#222]">A</span>
        <span className="mt-[2px] h-[3px] w-4 rounded-[1px]" style={{ background: bar }} />
      </button>
      <button
        type="button"
        title="Font color"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        className="inline-flex items-center justify-center w-4 h-7 rounded-r-[3px] hover:bg-[#e6e6e6] disabled:opacity-40"
      >
        <ChevronDown className="w-3 h-3 text-[#555]" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="fixed z-[90] w-[214px] border border-[#c6c6c6] bg-white p-2 shadow-lg"
              style={{ left: pos.left, top: pos.top }}
            >
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyColor(null)}
                className="mb-2 flex w-full items-center gap-2 px-1 py-1 text-left text-[12px] hover:bg-[#d4e8fb]"
              >
                <span className="inline-block h-4 w-4 border border-[#bdbdbd] bg-white" />
                Automatic
              </button>
              <p className="mb-1 px-1 text-[11px] text-[#666]">Theme Colors</p>
              <div className="mb-2 grid grid-cols-10 gap-[3px]">
                {THEME_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyColor(color)}
                    className={`h-[14px] w-[14px] border ${
                      bar.toLowerCase() === color.toLowerCase()
                        ? "border-[#2b579a] outline outline-1 outline-[#2b579a]"
                        : "border-[#cfcfcf]"
                    }`}
                    style={{ background: color }}
                  />
                ))}
              </div>
              <p className="mb-1 px-1 text-[11px] text-[#666]">Standard Colors</p>
              <div className="mb-2 grid grid-cols-10 gap-[3px]">
                {STANDARD_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyColor(color)}
                    className={`h-[14px] w-[14px] border ${
                      bar.toLowerCase() === color.toLowerCase()
                        ? "border-[#2b579a] outline outline-1 outline-[#2b579a]"
                        : "border-[#cfcfcf]"
                    }`}
                    style={{ background: color }}
                  />
                ))}
              </div>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => moreRef.current?.click()}
                className="w-full px-1 py-1 text-left text-[12px] hover:bg-[#d4e8fb]"
              >
                More Colors…
              </button>
              <input
                ref={moreRef}
                type="color"
                value={bar}
                className="sr-only"
                onChange={(event) => applyColor(event.target.value)}
              />
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

export default function SopRichEditor({
  value,
  onChange,
  userId,
  taskId,
  disabled = false,
  minHeight = 320,
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInputRef = useRef(null);
  const lastHtmlRef = useRef("");

  const uploadImageFile = useCallback(
    async (file) => {
      if (!file || !userId || !taskId) return null;
      if (!String(file.type || "").startsWith("image/")) {
        toast.error("Only image files can be inserted");
        return null;
      }
      if (file.size > 8 * 1024 * 1024) {
        toast.error("Image is too large (max 8 MB)");
        return null;
      }
      setUploadingImage(true);
      try {
        const body = new FormData();
        body.append("logged_in_user_id", String(userId));
        body.append("task_id", String(taskId));
        body.append("file", file);
        const res = await api.post("/task_sop/upload_image", body, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const url = res.data?.data?.url;
        if (!url) throw new Error(res.data?.message || "Upload failed");
        return url;
      } catch (err) {
        toast.error(err?.response?.data?.message || err?.message || "Image upload failed");
        return null;
      } finally {
        setUploadingImage(false);
      }
    },
    [userId, taskId]
  );

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      TextStyle,
      Underline,
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
      }),
      Image.configure({
        allowBase64: false,
        HTMLAttributes: { class: "sop-inline-img" },
      }),
      TableKit.configure({
        table: { resizable: false },
      }),
      Placeholder.configure({
        placeholder: "Write the SOP here… Paste screenshots with Ctrl+V.",
      }),
    ],
    content: value || EMPTY_DOC,
    editable: !disabled,
    editorProps: {
      attributes: {
        class: "task-sop-html sop-editor-surface focus:outline-none px-10 py-8",
        style: `min-height:${minHeight}px`,
      },
      transformPastedHTML: (html) => stripPastedFonts(html),
      handlePaste: (view, event) => {
        const clipboard = event.clipboardData;
        const items = Array.from(clipboard?.items || []);
        const imageItem = items.find((item) => item.type?.startsWith("image/"));
        const pastedHtml = clipboard?.getData("text/html") || "";
        const documentHtml = pastedHtml && pastedHtmlHasText(pastedHtml) ? pastedHtml : "";
        const htmlImages = documentHtml
          ? Array.from(
              new DOMParser()
                .parseFromString(`<div>${documentHtml}</div>`, "text/html")
                .querySelectorAll("img")
            )
          : [];
        const rtf = clipboard?.getData("text/rtf") || "";
        const documentHasImages =
          htmlImages.length > 0 || (Boolean(documentHtml) && /\\pict\b/.test(rtf));

        // A full document copied with Select All includes its text and screenshots.
        // Keep that document together, and upload each screenshot so it stays visible.
        if (documentHtml && documentHasImages) {
          event.preventDefault();
          const from = view.state.selection.from;
          const to = view.state.selection.to;
          const rtfImages = extractRtfImages(rtf);
          const doc = new DOMParser().parseFromString(
            `<div id="sop-paste-root">${stripPastedFonts(documentHtml)}</div>`,
            "text/html"
          );
          const root = doc.getElementById("sop-paste-root");
          const images = Array.from(root?.querySelectorAll("img") || []);

          const uploadTasks = images.map(async (img, index) => {
            const src = img.getAttribute("src") || "";
            if (!needsUploadedImage(src)) return { img, ok: true };

            let file = null;
            if (src.toLowerCase().startsWith("data:")) {
              file = dataUriToFile(src, index);
            }
            if (!file && src.toLowerCase().startsWith("blob:")) {
              try {
                const response = await fetch(src);
                const blob = await response.blob();
                file = new File([blob], `pasted-screenshot-${index + 1}.png`, {
                  type: blob.type || "image/png",
                });
              } catch {
                file = null;
              }
            }
            if (!file) {
              const embedded = rtfImages[index];
              if (embedded?.bytes?.length) {
                const ext = embedded.type === "image/jpeg" ? "jpg" : embedded.type.split("/")[1] || "png";
                file = new File([embedded.bytes], `pasted-screenshot-${index + 1}.${ext}`, {
                  type: embedded.type,
                });
              }
            }
            if (!file && images.length === 1 && imageItem) {
              file = imageItem.getAsFile();
            }
            if (!file) return { img, ok: false };

            const url = await uploadImageFile(file);
            if (!url) return { img, ok: false };
            img.setAttribute("src", url);
            if (!img.getAttribute("alt")) img.setAttribute("alt", "Screenshot");
            return { img, ok: true };
          });

          Promise.all(uploadTasks).then((results) => {
            let missing = 0;
            results.forEach(({ img, ok }) => {
              if (!ok) {
                missing += 1;
                img.remove();
              }
            });

            // Word can store screenshots only in RTF. If the HTML has no image tags,
            // add those screenshots after the pasted text.
            if (images.length === 0 && rtfImages.some(Boolean)) {
              missing = -1;
            }

            const insertHtml = async () => {
              if (missing === -1) {
                missing = 0;
                for (let index = 0; index < rtfImages.length; index += 1) {
                  const embedded = rtfImages[index];
                  if (!embedded?.bytes?.length) {
                    missing += 1;
                    continue;
                  }
                  const ext = embedded.type === "image/jpeg" ? "jpg" : "png";
                  const file = new File([embedded.bytes], `pasted-screenshot-${index + 1}.${ext}`, {
                    type: embedded.type,
                  });
                  const url = await uploadImageFile(file);
                  if (!url) {
                    missing += 1;
                    continue;
                  }
                  const img = doc.createElement("img");
                  img.setAttribute("src", url);
                  img.setAttribute("alt", "Screenshot");
                  const paragraph = doc.createElement("p");
                  paragraph.appendChild(img);
                  root.appendChild(paragraph);
                }
              }

              if (!root || view.isDestroyed) return;
              const slice = ProseMirrorDOMParser.fromSchema(view.state.schema).parseSlice(root);
              const size = view.state.doc.content.size;
              const start = Math.min(from, size);
              const end = Math.min(Math.max(to, start), size);
              view.dispatch(view.state.tr.replaceRange(start, end, slice).scrollIntoView());
              if (missing > 0) {
                toast.error(
                  missing === 1
                    ? "1 screenshot from the copied document could not be pasted"
                    : `${missing} screenshots from the copied document could not be pasted`
                );
              }
            };
            insertHtml();
          });
          return true;
        }

        if (!imageItem) return false;
        event.preventDefault();
        const file = imageItem.getAsFile();
        if (!file) return true;
        uploadImageFile(file).then((url) => {
          if (!url) return;
          const node = view.state.schema.nodes.image?.create({
            src: url,
            alt: "Screenshot",
          });
          if (!node) return;
          view.dispatch(view.state.tr.replaceSelectionWith(node));
        });
        return true;
      },
      handleDrop: (view, event) => {
        const file = event.dataTransfer?.files?.[0];
        if (!file || !String(file.type || "").startsWith("image/")) return false;
        event.preventDefault();
        uploadImageFile(file).then((url) => {
          if (!url) return;
          const node = view.state.schema.nodes.image?.create({
            src: url,
            alt: "Screenshot",
          });
          if (!node) return;
          const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
          const pos = coords?.pos ?? view.state.selection.from;
          view.dispatch(view.state.tr.insert(pos, node));
        });
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      lastHtmlRef.current = html;
      onChange?.(html);
    },
  });

  // Load external value (draft/live) when it changes and editor is idle
  useEffect(() => {
    if (!editor) return;
    const next = value || EMPTY_DOC;
    if (next === lastHtmlRef.current) return;
    if (editor.isFocused) return;
    lastHtmlRef.current = next;
    editor.commands.setContent(next, false);
  }, [value, editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [disabled, editor]);

  const insertCallout = (kind, label) => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent(
        `<p class="sop-callout sop-${kind}"><strong>${label}:</strong> </p>`
      )
      .run();
  };

  const setLink = () => {
    if (!editor) return;
    const prev = editor.getAttributes("link").href || "";
    const url = window.prompt("Link URL", prev);
    if (url === null) return;
    if (!url.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };

  const onPickImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const url = await uploadImageFile(file);
    if (url && editor) {
      editor.chain().focus().setImage({ src: url, alt: file.name || "Screenshot" }).run();
    }
  };

  if (!editor) return null;

  const shell = (
    <div
      className={`flex flex-col border border-[#c6c6c6] rounded-sm bg-white overflow-visible ${
        fullscreen ? "fixed inset-3 z-[80] shadow-2xl" : ""
      }`}
    >
      <style>{SOP_CSS}{`
        .sop-editor-surface { min-height: ${minHeight}px; font-family: Calibri, Carlito, "Segoe UI", sans-serif; }
        .sop-editor-surface, .sop-editor-surface *:not(img) { font-family: Calibri, Carlito, "Segoe UI", sans-serif !important; }
        .sop-editor-surface p { font-size: 15px; }
        .sop-editor-surface.ProseMirror p.is-editor-empty:first-child::before {
          color: #94a3b8;
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }
        .sop-editor-surface strong, .sop-editor-surface b { color: inherit; }
        .sop-editor-surface span[style] { line-height: inherit; }
        .sop-editor-surface table { border-collapse: collapse; width: 100%; margin: 0.5rem 0; }
        .sop-editor-surface td, .sop-editor-surface th {
          border: 1px solid #cbd5e1; padding: 0.4rem 0.55rem; min-width: 80px; vertical-align: top;
        }
        .sop-editor-surface th { background: #dbeafe; font-weight: 700; }
        .sop-editor-surface img { max-width: 100%; height: auto; border-radius: 8px; margin: 0.4rem 0; }
        .sop-editor-surface .selectedCell { outline: 2px solid #3b82f6; }
      `}</style>

      <div className="relative z-40 flex flex-wrap items-center gap-0.5 px-1.5 py-1 border-b border-[#d0d0d0] bg-[#f3f3f3]">
        <ToolbarBtn title="Undo" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>
          <Undo2 className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Redo" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>
          <Redo2 className="w-4 h-4" />
        </ToolbarBtn>
        <span className="w-px h-5 bg-[#d0d0d0] mx-1" />
        <ToolbarBtn
          title="Heading 1"
          active={editor.isActive("heading", { level: 1 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        >
          <Heading1 className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Heading 2"
          active={editor.isActive("heading", { level: 2 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Bold"
          active={editor.isActive("bold")}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Italic"
          active={editor.isActive("italic")}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Underline"
          active={editor.isActive("underline")}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <UnderlineIcon className="w-4 h-4" />
        </ToolbarBtn>
        <span className="w-px h-5 bg-[#d0d0d0] mx-1" />
        <FontSizeControl editor={editor} disabled={disabled} />
        <FontColorControl editor={editor} disabled={disabled} />
        <span className="w-px h-5 bg-[#d0d0d0] mx-1" />
        <ToolbarBtn
          title="Bullet list"
          active={editor.isActive("bulletList")}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Numbered list"
          active={editor.isActive("orderedList")}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Insert table"
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }
        >
          <TableIcon className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Link" active={editor.isActive("link")} onClick={setLink}>
          <Link2 className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn
          title={uploadingImage ? "Uploading…" : "Insert image"}
          disabled={uploadingImage || disabled}
          onClick={() => imageInputRef.current?.click()}
        >
          <ImagePlus className="w-4 h-4" />
        </ToolbarBtn>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onPickImage}
        />
        <span className="w-px h-5 bg-[#d0d0d0] mx-1" />
        <ToolbarBtn title="Note callout" onClick={() => insertCallout("note", "Note")}>
          <StickyNote className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Tip callout" onClick={() => insertCallout("tip", "Tip")}>
          <Lightbulb className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Warning callout" onClick={() => insertCallout("warning", "Warning")}>
          <AlertTriangle className="w-4 h-4" />
        </ToolbarBtn>
        <div className="flex-1" />
        <ToolbarBtn
          title={fullscreen ? "Exit full screen" : "Full screen"}
          onClick={() => setFullscreen((v) => !v)}
        >
          {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </ToolbarBtn>
      </div>

      <div className={`overflow-y-auto bg-[#e8e8e8] ${fullscreen ? "flex-1" : "max-h-[520px]"}`}>
        <div className="mx-auto my-3 max-w-[816px] bg-white shadow-[0_0_0_1px_#d0d0d0,0_2px_8px_rgba(0,0,0,0.08)]">
          <EditorContent editor={editor} />
        </div>
      </div>

      {editor.isActive("table") && (
        <div className="flex flex-wrap gap-1 px-2 py-1.5 border-t border-slate-200 bg-slate-50 text-xs">
          <button
            type="button"
            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          >
            + Col
          </button>
          <button
            type="button"
            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().deleteColumn().run()}
          >
            − Col
          </button>
          <button
            type="button"
            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().addRowAfter().run()}
          >
            + Row
          </button>
          <button
            type="button"
            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().deleteRow().run()}
          >
            − Row
          </button>
          <button
            type="button"
            className="px-2 py-1 rounded border border-red-200 text-red-700 bg-white hover:bg-red-50"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().deleteTable().run()}
          >
            Delete table
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {fullscreen ? (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/40"
          onClick={() => setFullscreen(false)}
        />
      ) : null}
      {shell}
    </>
  );
}

/** True when HTML has meaningful content (not just empty paragraphs). */
export function sopHtmlHasContent(html) {
  const text = String(html || "")
    .replace(/<img\b[^>]*>/gi, "IMG")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .trim();
  return text.length > 0;
}
