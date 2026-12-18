"use client";

import { useEffect, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { cleanHtml, linkAddress } from "../../../../../supabase/functions/school-outreach/email";

const TOOL = "px-2.5 py-1 text-sm rounded-md transition-colors disabled:opacity-40";
const FIELD =
  "px-2.5 py-1.5 text-sm rounded-md border border-gray-200 bg-white text-rise-black focus:border-rise-green focus:outline-none";

interface LinkDraft {
  text: string;
  address: string;
  /** The words already selected in the message. */
  selected: string;
}

/** What the link form starts with: the link under the cursor, or the selected words. */
function linkAtCursor(editor: Editor): LinkDraft {
  if (editor.isActive("link")) editor.chain().extendMarkRange("link").run();
  const { from, to } = editor.state.selection;
  const selected = editor.state.doc.textBetween(from, to, " ", " ");
  return { text: selected, selected, address: editor.getAttributes("link").href ?? "" };
}

/**
 * The message box of an email, with the formatting a mail app offers: bold,
 * italic, underline, lists and links. Only that formatting survives, here and
 * in what is sent (cleanHtml).
 */
export default function RichEmailEditor({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (html: string) => void;
  disabled: boolean;
}) {
  const [link, setLink] = useState<LinkDraft | null>(null);
  const [linkError, setLinkError] = useState(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
    ],
    content: value,
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": "Message",
        "aria-multiline": "true",
        class: "h-full px-4 py-3 focus:outline-none",
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          document.getElementById("review-link-button")?.click();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => onChange(cleanHtml(editor.getHTML())),
  });

  // Follows changes made outside the editor, such as "Undo my changes".
  useEffect(() => {
    if (editor && cleanHtml(editor.getHTML()) !== value) editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive("bold") ?? false,
      italic: editor?.isActive("italic") ?? false,
      underline: editor?.isActive("underline") ?? false,
      bulletList: editor?.isActive("bulletList") ?? false,
      orderedList: editor?.isActive("orderedList") ?? false,
      href: (editor?.getAttributes("link").href as string | undefined) ?? "",
    }),
  });

  if (!editor || !active) return <div className="flex-1 rounded-lg border border-gray-200" />;

  const openLink = () => {
    setLinkError(false);
    setLink(linkAtCursor(editor));
  };

  const closeLink = () => {
    setLink(null);
    editor.commands.focus();
  };

  const applyLink = () => {
    if (!link) return;
    const address = linkAddress(link.address);
    if (!address) {
      setLinkError(true);
      return;
    }
    if (link.selected && link.text === link.selected) {
      // Only the address is new: link the words where they are, keeping their
      // formatting and paragraphs.
      editor.chain().focus().setLink({ href: address }).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: link.text.trim() || link.address.trim(),
          marks: [{ type: "link", attrs: { href: address } }],
        })
        .unsetMark("link")
        .run();
    }
    setLink(null);
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    setLink(null);
  };

  const tools = [
    { label: "Bold", face: <b>B</b>, on: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: "Italic", face: <i>I</i>, on: active.italic, run: () => editor.chain().focus().toggleItalic().run() },
    {
      label: "Underline",
      face: <u>U</u>,
      on: active.underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Bulleted list",
      face: "• List",
      on: active.bulletList,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      face: "1. List",
      on: active.orderedList,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
  ];

  // Enter and Escape act on the link form, not on the popup around it.
  const linkKeys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyLink();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeLink();
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 rounded-lg border border-gray-200 focus-within:border-rise-green">
      <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-gray-100">
        {tools.map((tool) => (
          <button
            key={tool.label}
            type="button"
            title={tool.label}
            aria-label={tool.label}
            aria-pressed={tool.on}
            // Keeps the selection in the message while the button is pressed.
            onMouseDown={(e) => e.preventDefault()}
            onClick={tool.run}
            disabled={disabled}
            className={`${TOOL} ${tool.on ? "bg-rise-green/10 text-rise-green" : "text-rise-brown hover:bg-gray-100"}`}
          >
            {tool.face}
          </button>
        ))}
        <button
          id="review-link-button"
          type="button"
          title="Add a link (Ctrl+K)"
          aria-pressed={active.href !== ""}
          onMouseDown={(e) => e.preventDefault()}
          onClick={openLink}
          disabled={disabled}
          className={`${TOOL} ${active.href ? "bg-rise-green/10 text-rise-green" : "text-rise-brown hover:bg-gray-100"}`}
        >
          🔗 Link
        </button>
      </div>

      {link ? (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-100 bg-gray-50">
          <input
            aria-label="Text to show"
            placeholder="Text to show"
            value={link.text}
            onChange={(e) => setLink({ ...link, text: e.target.value })}
            onKeyDown={linkKeys}
            className={`${FIELD} flex-1 min-w-36`}
          />
          <input
            aria-label="Web address"
            placeholder="Paste or type a link"
            autoFocus
            value={link.address}
            onChange={(e) => {
              setLinkError(false);
              setLink({ ...link, address: e.target.value });
            }}
            onKeyDown={linkKeys}
            className={`${FIELD} flex-1 min-w-48 ${linkError ? "border-red-400" : ""}`}
          />
          <button type="button" onClick={applyLink} className={`${TOOL} bg-rise-green text-white`}>
            Apply
          </button>
          <button type="button" onClick={closeLink} className={`${TOOL} text-rise-brown hover:bg-gray-100`}>
            Cancel
          </button>
          {linkError && <p className="w-full text-xs text-red-600">Enter a web address or an email address.</p>}
        </div>
      ) : (
        active.href &&
        !disabled && (
          <div className="flex items-center gap-3 px-3 py-1.5 text-xs border-b border-gray-100 bg-gray-50">
            <a href={active.href} target="_blank" rel="noreferrer" className="min-w-0 truncate text-rise-green underline">
              {active.href}
            </a>
            <button type="button" onClick={openLink} className="shrink-0 font-medium text-rise-brown">
              Change
            </button>
            <button type="button" onClick={removeLink} className="shrink-0 font-medium text-rise-brown">
              Remove
            </button>
          </div>
        )
      )}

      <EditorContent
        editor={editor}
        className="flex-1 overflow-y-auto text-sm leading-relaxed text-rise-black break-words [&_p]:min-h-[1lh] [&_p]:mb-3 [&_li_p]:mb-0 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_ul]:mb-3 [&_ol]:mb-3 [&_a]:text-rise-green [&_a]:underline"
      />
    </div>
  );
}
