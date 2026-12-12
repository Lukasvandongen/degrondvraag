import { useEffect, useRef, useState } from "react";
import { mergeAttributes } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import "./TipTapEditor.css";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Circle,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  Image as ImageIcon,
  Link as LinkIcon,
  List,
  ListOrdered,
  Maximize2,
  Pilcrow,
  Quote,
  Redo2,
  SlidersHorizontal,
  Type,
  Undo2,
  Underline as UnderlineIcon,
} from "lucide-react";

const editorCopy = {
  nl: {
    body: "Tekst van het essay",
    toolbar: "Tekstopmaak",
    placeholder: "Begin hier met schrijven…",
    undo: "Ongedaan maken",
    redo: "Opnieuw uitvoeren",
    quote: "Citaat",
    link: "Link bewerken",
    removeLink: "Link verwijderen",
    apply: "Toepassen",
    cancel: "Annuleren",
    invalidUrl: "Vul een geldig webadres in.",
    align: "Uitlijning",
    bold: "Vet",
    italic: "Cursief",
    underline: "Onderstrepen",
    h1: "Kop 1",
    h2: "Kop 2",
    bullet: "Lijst",
    ordered: "Genummerde lijst",
    paragraph: "Alinea",
    upload: "Afbeelding uploaden",
    url: "Afbeelding via URL",
    uploading: "Afbeelding uploaden…",
    uploadError: "Afbeelding uploaden is mislukt.",
    mediaPanel: "Afbeelding bewerken",
    width: "Breedte",
    height: "Hoogte (px)",
    heightAuto: "Automatisch",
    shape: "Vorm",
    objectFit: "Vulling",
    alt: "Alternatieve tekst",
    caption: "Bijschrift of bron",
    insertCaption: "Bijschrift invoegen",
    alignLeft: "Links",
    alignCenter: "Midden",
    alignRight: "Rechts",
    rectangle: "Rechthoek",
    rounded: "Afgerond",
    circle: "Ovaal",
    contain: "Passend",
    cover: "Vullend",
  },
  en: {
    body: "Essay text",
    toolbar: "Text formatting",
    placeholder: "Start writing here…",
    undo: "Undo",
    redo: "Redo",
    quote: "Quote",
    link: "Edit link",
    removeLink: "Remove link",
    apply: "Apply",
    cancel: "Cancel",
    invalidUrl: "Enter a valid web address.",
    align: "Alignment",
    bold: "Bold",
    italic: "Italic",
    underline: "Underline",
    h1: "Heading 1",
    h2: "Heading 2",
    bullet: "Bullet list",
    ordered: "Numbered list",
    paragraph: "Paragraph",
    upload: "Upload image",
    url: "Image from URL",
    uploading: "Uploading image…",
    uploadError: "Image upload failed.",
    mediaPanel: "Edit image",
    width: "Width",
    height: "Height (px)",
    heightAuto: "Automatic",
    shape: "Shape",
    objectFit: "Fit",
    alt: "Alt text",
    caption: "Caption or source",
    insertCaption: "Insert caption",
    alignLeft: "Left",
    alignCenter: "Center",
    alignRight: "Right",
    rectangle: "Sharp",
    rounded: "Rounded",
    circle: "Oval",
    contain: "Contain",
    cover: "Cover",
  },
};

// Older manuscripts stored the image controls only in the inline style.
function imageLength(element, name) {
  const length = element.style[name] || element.getAttribute(name);
  if (!length) return null;
  return /^\d+$/.test(length) ? length + "px" : length;
}

const EditableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      alt: {
        default: "",
      },
      title: {
        default: "",
      },
      width: {
        default: "100%",
        parseHTML: (element) => imageLength(element, "width"),
      },
      height: {
        default: "auto",
        parseHTML: (element) => imageLength(element, "height"),
      },
      align: {
        default: "center",
        parseHTML: ({ style }) => {
          if (style.marginLeft === "auto" && style.marginRight !== "auto")
            return "right";
          if (style.marginRight === "auto" && style.marginLeft !== "auto")
            return "left";
          return "center";
        },
      },
      radius: {
        default: "8px",
        parseHTML: (element) => element.style.borderRadius || null,
      },
      objectFit: {
        default: "cover",
        parseHTML: (element) => element.style.objectFit || null,
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const { align, width, height, radius, objectFit, style, ...attributes } =
      HTMLAttributes;
    const margin =
      align === "right"
        ? "margin-left:auto;margin-right:0;"
        : align === "left"
          ? "margin-left:0;margin-right:auto;"
          : "margin-left:auto;margin-right:auto;";

    return [
      "img",
      mergeAttributes(attributes, {
        style: [
          "display:block;",
          "max-width:100%;",
          width ? `width:${width};` : "",
          height && height !== "auto" ? `height:${height};` : "height:auto;",
          radius ? `border-radius:${radius};` : "",
          objectFit ? `object-fit:${objectFit};` : "",
          margin,
          style || "",
        ].join(""),
      }),
    ];
  },
});

function getToolbarItems(t) {
  return [
    {
      name: t.undo,
      icon: Undo2,
      action: (editor) => editor.chain().focus().undo().run(),
      disabled: (editor) => !editor.can().undo(),
    },
    {
      name: t.redo,
      icon: Redo2,
      action: (editor) => editor.chain().focus().redo().run(),
      disabled: (editor) => !editor.can().redo(),
    },
    {
      name: t.bold,
      divider: true,
      icon: Bold,
      action: (editor) => editor.chain().focus().toggleBold().run(),
      active: "bold",
    },
    {
      name: t.italic,
      icon: Italic,
      action: (editor) => editor.chain().focus().toggleItalic().run(),
      active: "italic",
    },
    {
      name: t.underline,
      icon: UnderlineIcon,
      action: (editor) => editor.chain().focus().toggleUnderline().run(),
      active: "underline",
    },
    {
      name: t.h1,
      divider: true,
      icon: Heading1,
      action: (editor) =>
        editor.chain().focus().toggleHeading({ level: 1 }).run(),
      isActive: (editor) => editor.isActive("heading", { level: 1 }),
    },
    {
      name: t.h2,
      icon: Heading2,
      action: (editor) =>
        editor.chain().focus().toggleHeading({ level: 2 }).run(),
      isActive: (editor) => editor.isActive("heading", { level: 2 }),
    },
    {
      name: t.quote,
      icon: Quote,
      action: (editor) => editor.chain().focus().toggleBlockquote().run(),
      active: "blockquote",
    },
    {
      name: t.bullet,
      icon: List,
      action: (editor) => editor.chain().focus().toggleBulletList().run(),
      active: "bulletList",
    },
    {
      name: t.ordered,
      icon: ListOrdered,
      action: (editor) => editor.chain().focus().toggleOrderedList().run(),
      active: "orderedList",
    },
    {
      name: t.paragraph,
      icon: Pilcrow,
      action: (editor) => editor.chain().focus().setParagraph().run(),
      active: "paragraph",
    },
  ];
}

const extensions = [
  StarterKit,
  Underline,
  Link.configure({ openOnClick: false, defaultProtocol: "https" }),
  Placeholder.configure({
    placeholder: ({ editor }) =>
      editorCopy[editor.options.editorProps.attributes.lang]?.placeholder ||
      editorCopy.nl.placeholder,
  }),
  EditableImage.configure({ inline: false, allowBase64: false }),
];

function editorUrl(input, image) {
  const address = input.trim();
  if (!address) return null;
  if (!image && /^(#|\/(?!\/))/.test(address)) return address;
  try {
    const url = new URL(
      /^[a-z][a-z\d+.-]*:/i.test(address) ? address : "https://" + address,
    );
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
    if (!image && url.protocol === "mailto:" && url.pathname) return url.href;
  } catch {
    return null;
  }
  return null;
}

export default function TipTapEditor({
  value,
  onChange,
  language = "nl",
  contentLanguage = language,
  onUploadImage,
  onUploadingChange,
}) {
  const t = editorCopy[language] || editorCopy.nl;
  const fileInputRef = useRef(null);
  const urlInputRef = useRef(null);
  const pendingUpload = useRef(null);
  const lastEmittedValue = useRef(value || "");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [urlMode, setUrlMode] = useState(null);
  const [invalidUrl, setInvalidUrl] = useState(false);

  const editor = useEditor({
    extensions,
    content: value || "",
    onTransaction({ transaction }) {
      // Keep the intended insertion point while the author carries on writing.
      if (pendingUpload.current && transaction.docChanged) {
        const anchor = pendingUpload.current;
        anchor.position = transaction.mapping.map(anchor.position, -1);
      }
    },
    onUpdate({ editor: activeEditor }) {
      const html = activeEditor.getHTML();
      lastEmittedValue.current = html;
      onChange(html);
    },
    editorProps: {
      attributes: {
        class:
          "writer-page prose prose-editorial max-w-none prose-headings:text-ink prose-a:text-accent",
        lang: contentLanguage,
        role: "textbox",
        "aria-label": t.body,
        "aria-multiline": "true",
        spellcheck: "true",
      },
    },
  });

  useEffect(() => {
    if (!editor) return;
    const nextValue = value || "";
    if (nextValue === lastEmittedValue.current) return;
    lastEmittedValue.current = nextValue;
    if (editor.getHTML() !== nextValue) {
      if (pendingUpload.current) pendingUpload.current.cancelled = true;
      editor
        .chain()
        .setContent(nextValue, false)
        .setMeta("addToHistory", false)
        .run();
      setUrlMode(null);
    }
  }, [editor, value]);

  useEffect(
    () => () => {
      pendingUpload.current?.notify?.(false);
      pendingUpload.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!urlMode) return;
    urlInputRef.current?.focus();
    urlInputRef.current?.select();
  }, [urlMode]);

  const handleUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !onUploadImage || !editor || pendingUpload.current) return;

    const anchor = {
      position: editor.state.selection.to,
      notify: onUploadingChange,
    };
    pendingUpload.current = anchor;
    try {
      setUploading(true);
      anchor.notify?.(true);
      setUploadError("");
      const url = await onUploadImage(file);
      if (
        pendingUpload.current !== anchor ||
        anchor.cancelled ||
        editor.isDestroyed
      )
        return;
      editor.commands.insertContentAt(
        anchor.position,
        { type: "image", attrs: { src: url } },
        { updateSelection: !editor.isFocused },
      );
    } catch {
      if (pendingUpload.current === anchor && !anchor.cancelled)
        setUploadError(t.uploadError);
    } finally {
      if (pendingUpload.current === anchor) {
        pendingUpload.current = null;
        anchor.notify?.(false);
        setUploading(false);
      }
    }
  };

  const toggleAddress = (mode) => {
    setInvalidUrl(false);
    setUrlMode(mode === urlMode ? null : mode);
  };

  const applyAddress = () => {
    const href = editorUrl(urlInputRef.current.value, urlMode === "image");
    if (!href) {
      setInvalidUrl(true);
      urlInputRef.current.focus();
      return;
    }
    const chain = editor.chain().focus();
    if (urlMode === "image") {
      chain.setImage({ src: href });
    } else if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({
        type: "text",
        text: href,
        marks: [{ type: "link", attrs: { href } }],
      });
    } else {
      chain.extendMarkRange("link").setLink({ href });
    }
    chain.run();
    setUrlMode(null);
  };

  const selection = editor?.state.selection;
  const selectedImage =
    selection?.node?.type.name === "image" ? selection.node.attrs : null;
  const updateImage = (attrs) => {
    // Keep focus on the current form control while editing the selected node.
    editor
      .chain()
      .updateAttributes("image", attrs)
      .setNodeSelection(selection.from)
      .run();
  };

  const insertCaption = () => {
    const caption = selectedImage?.title?.trim();
    if (!caption) return;
    editor
      .chain()
      .focus()
      .insertContentAt(selection.to, {
        type: "paragraph",
        content: [{ type: "text", marks: [{ type: "italic" }], text: caption }],
      })
      .run();
  };

  if (!editor) {
    return (
      <div className="min-h-[360px] rounded-lg border border-line bg-surface" />
    );
  }

  return (
    <div
      className="manuscript-editor"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" && urlMode) {
          event.preventDefault();
          setUrlMode(null);
          editor.commands.focus();
        } else if (
          event.key === "Enter" &&
          event.target instanceof HTMLInputElement
        ) {
          // Inputs belong to the outer save form. Enter only confirms this control.
          event.preventDefault();
          if (event.target === urlInputRef.current) applyAddress();
          else editor.commands.focus();
        } else if (
          event.key.toLowerCase() === "k" &&
          (event.ctrlKey || event.metaKey) &&
          !selectedImage
        ) {
          event.preventDefault();
          toggleAddress("link");
        }
      }}
    >
      <div className="writer-tools">
        <div className="writer-buttons" role="group" aria-label={t.toolbar}>
          {getToolbarItems(t).map((item) => {
            const Icon = item.icon;
            const active = item.isActive
              ? item.isActive(editor)
              : item.active && editor.isActive(item.active);
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => {
                  setUrlMode(null);
                  item.action(editor);
                }}
                className={item.divider ? "writer-break" : undefined}
                disabled={item.disabled?.(editor)}
                aria-pressed={active}
                aria-label={item.name}
                title={item.name}
              >
                <Icon size={17} />
              </button>
            );
          })}
          <button
            type="button"
            className="writer-break"
            onClick={() => toggleAddress("link")}
            disabled={Boolean(selectedImage)}
            aria-expanded={urlMode === "link"}
            aria-label={t.link}
            aria-keyshortcuts="Control+k Meta+k"
            title={t.link}
          >
            <LinkIcon size={17} />
          </button>
          {onUploadImage && (
            <button
              type="button"
              onClick={() => {
                setUrlMode(null);
                fileInputRef.current?.click();
              }}
              disabled={uploading}
              aria-label={t.upload}
              title={t.upload}
            >
              <ImagePlus size={17} />
            </button>
          )}
          <button
            type="button"
            onClick={() => toggleAddress("image")}
            aria-expanded={urlMode === "image"}
            aria-label={t.url}
            title={t.url}
          >
            <ImageIcon size={17} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleUpload}
          />
        </div>

        {urlMode && (
          <div className="writer-address">
            <label>
              <span>{urlMode === "image" ? t.url : t.link}</span>
              <input
                key={urlMode}
                ref={urlInputRef}
                className="field"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                defaultValue={
                  urlMode === "link"
                    ? editor.getAttributes("link").href || ""
                    : ""
                }
                aria-invalid={invalidUrl}
                onChange={() => setInvalidUrl(false)}
              />
            </label>
            <button type="button" onClick={applyAddress}>
              {t.apply}
            </button>
            {urlMode === "link" && editor.isActive("link") && (
              <button
                type="button"
                onClick={() => {
                  editor
                    .chain()
                    .focus()
                    .extendMarkRange("link")
                    .unsetLink()
                    .run();
                  setUrlMode(null);
                }}
              >
                {t.removeLink}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setUrlMode(null);
                editor.commands.focus();
              }}
            >
              {t.cancel}
            </button>
            {invalidUrl && (
              <p role="alert" className="w-full text-red-300">
                {t.invalidUrl}
              </p>
            )}
          </div>
        )}
        {uploading && (
          <p role="status" className="p-2 text-sm text-muted">
            {t.uploading}
          </p>
        )}
        {uploadError && (
          <p role="alert" className="p-2 text-sm text-red-300">
            {uploadError}
          </p>
        )}

        {selectedImage && !urlMode && (
          <div className="writer-media">
            <div className="mb-3 flex items-center gap-2 text-sm font-medium text-ink">
              <SlidersHorizontal size={16} />
              {t.mediaPanel}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <label className="space-y-1 lg:col-span-3">
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Maximize2 size={13} />
                  {t.width} · {selectedImage.width}
                </span>
                <input
                  type="range"
                  min="20"
                  max="100"
                  step="5"
                  value={Number.parseInt(selectedImage.width, 10) || 100}
                  onChange={(event) =>
                    updateImage({ width: `${event.target.value}%` })
                  }
                  className="h-10 w-full accent-current"
                />
              </label>
              <label className="space-y-1 lg:col-span-2">
                <span className="text-xs text-muted">{t.height}</span>
                <input
                  type="number"
                  min="0"
                  max="1400"
                  value={
                    selectedImage.height === "auto"
                      ? ""
                      : Number.parseInt(selectedImage.height, 10) || ""
                  }
                  onChange={(event) =>
                    updateImage({
                      height:
                        Number(event.target.value) <= 0
                          ? "auto"
                          : `${Math.min(1400, Math.round(Number(event.target.value)))}px`,
                    })
                  }
                  className="field py-2"
                  placeholder={t.heightAuto}
                />
              </label>
              <label className="space-y-1 lg:col-span-2">
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Circle size={12} />
                  {t.shape}
                </span>
                <select
                  className="field py-2"
                  value={selectedImage.radius || "8px"}
                  onChange={(event) =>
                    updateImage({ radius: event.target.value })
                  }
                >
                  <option value="0px">{t.rectangle}</option>
                  <option value="8px">{t.rounded}</option>
                  <option value="999px">{t.circle}</option>
                </select>
              </label>
              <label className="space-y-1 lg:col-span-2">
                <span className="text-xs text-muted">{t.objectFit}</span>
                <select
                  className="field py-2"
                  value={selectedImage.objectFit || "cover"}
                  onChange={(event) =>
                    updateImage({ objectFit: event.target.value })
                  }
                >
                  <option value="cover">{t.cover}</option>
                  <option value="contain">{t.contain}</option>
                </select>
              </label>
              <div className="space-y-1 lg:col-span-3">
                <span className="text-xs text-muted">{t.align}</span>
                <div className="flex gap-2">
                  {[
                    { value: "left", icon: AlignLeft, label: t.alignLeft },
                    {
                      value: "center",
                      icon: AlignCenter,
                      label: t.alignCenter,
                    },
                    { value: "right", icon: AlignRight, label: t.alignRight },
                  ].map((option) => {
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => updateImage({ align: option.value })}
                        className={`grid h-10 flex-1 place-items-center rounded-md border transition ${
                          selectedImage.align === option.value
                            ? "border-accent/30 bg-accent/10 text-accent"
                            : "border-line bg-wash text-muted hover:border-accent/30"
                        }`}
                        aria-label={option.label}
                        aria-pressed={selectedImage.align === option.value}
                        title={option.label}
                      >
                        <Icon size={16} />
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="space-y-1 lg:col-span-5">
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Type size={12} />
                  {t.alt}
                </span>
                <input
                  className="field py-2"
                  value={selectedImage.alt || ""}
                  onChange={(event) => updateImage({ alt: event.target.value })}
                />
              </label>
              <label className="space-y-1 lg:col-span-5">
                <span className="text-xs text-muted">{t.caption}</span>
                <input
                  className="field py-2"
                  value={selectedImage.title || ""}
                  onChange={(event) =>
                    updateImage({ title: event.target.value })
                  }
                />
              </label>
              <button
                type="button"
                onClick={insertCaption}
                disabled={!selectedImage.title?.trim()}
                className="self-end rounded-md border border-line bg-wash px-3 py-2 text-sm text-muted transition hover:border-accent/30 hover:text-ink lg:col-span-2"
              >
                {t.insertCaption}
              </button>
            </div>
          </div>
        )}
      </div>

      <EditorContent editor={editor} onFocus={() => setUrlMode(null)} />
    </div>
  );
}
