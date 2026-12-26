"use client";

import { useState } from "react";
import { Link2Off } from "lucide-react";
import { Overlay } from "@/components/ui/Overlay";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";

export interface LinkDraft { text: string; url: string; editing: boolean }

/** KÖPRÜ EKLE — görünen metin + adres. İmleç bir bağlantının içindeyse onu düzenler. */
export function LinkDialog({ draft, onClose, onApply, onRemove }: {
  draft: LinkDraft;
  onClose: () => void;
  onApply: (_text: string, _url: string) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState(draft.text);
  const [url, setUrl] = useState(draft.url);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const raw = url.trim();
    if (!raw) return setError("Bir adres yazın.");
    const mail = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(raw);
    const full = mail ? `mailto:${raw}` : /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    if (!/^(https?:|mailto:)/i.test(full)) return setError("Yalnız web (https://) ya da e-posta adresi eklenebilir.");
    onApply(text.trim() || raw, full);
  }

  return (
    <Overlay
      open
      onClose={onClose}
      size="sm"
      title={draft.editing ? "Bağlantıyı düzenle" : "Bağlantı ekle"}
      footer={
        <div className="flex w-full items-center gap-2">
          {draft.editing && (
            <Button variant="ghost" onClick={onRemove} className="-ml-2 text-danger hover:bg-danger-soft hover:text-danger">
              <Link2Off size={15} aria-hidden /> Kaldır
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
            <Button type="submit" form="doc-link">{draft.editing ? "Kaydet" : "Ekle"}</Button>
          </div>
        </div>
      }
    >
      <form id="doc-link" onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <Field label="Görünen metin">
          <TextInput value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Adres" error={error}>
          <TextInput autoFocus inputMode="url" value={url} placeholder="https://" onChange={(e) => { setUrl(e.target.value); setError(null); }} />
        </Field>
      </form>
    </Overlay>
  );
}
