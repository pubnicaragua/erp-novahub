import { useEffect, useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';

interface TaskAttachmentPreviewListProps {
  files: File[];
  onRemove?: (index: number) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}

/** Vista previa local de las evidencias antes de subirlas; las URL temporales se liberan al desmontar cada tarjeta. */
export function TaskAttachmentPreviewList({
  files,
  onRemove,
  disabled = false,
  label = 'Vista previa de archivos adjuntos',
  className = '',
}: TaskAttachmentPreviewListProps) {
  if (files.length === 0) return null;

  return (
    <ul className={`grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 ${className}`} aria-label={label}>
      {files.map((file, index) => (
        <TaskAttachmentPreviewCard
          key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
          file={file}
          disabled={disabled}
          onRemove={onRemove ? () => onRemove(index) : undefined}
        />
      ))}
    </ul>
  );
}

function TaskAttachmentPreviewCard({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove?: () => void }) {
  const previewType = getInlinePreviewType(file);
  const previewUrl = useLocalPreviewUrl(previewType ? file : null);

  return (
    <li className="min-w-0 overflow-hidden rounded-xl border border-border/50 bg-background">
      <div className="flex min-w-0 items-center gap-2 p-2.5">
        <Paperclip className="size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold" title={file.name}>{file.name}</p>
          <p className="text-[10px] text-muted-foreground">
            {previewType === 'pdf' ? 'PDF' : previewType === 'image' ? 'Imagen' : 'Archivo'}
            {formatFileSize(file.size) ? ` · ${formatFileSize(file.size)}` : ''}
          </p>
        </div>
        {onRemove && (
          <button
            type="button"
            aria-label={`Quitar ${file.name}`}
            className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            onClick={onRemove}
            disabled={disabled}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="mx-2.5 mb-2.5 overflow-hidden rounded-lg border border-border/40 bg-muted/30">
        {previewType === 'image' && previewUrl ? (
          <img src={previewUrl} alt={`Vista previa de ${file.name}`} className="h-36 w-full object-contain" />
        ) : previewType === 'pdf' && previewUrl ? (
          <iframe src={previewUrl} title={`Vista previa de ${file.name}`} className="h-36 w-full bg-white" />
        ) : (
          <div className="flex h-20 items-center justify-center gap-2 px-3 text-center text-xs text-muted-foreground">
            <FileText className="size-4 shrink-0" />
            {previewType ? 'Preparando vista previa…' : 'Vista previa no disponible para este formato.'}
          </div>
        )}
      </div>
    </li>
  );
}

function getInlinePreviewType(file: File): 'image' | 'pdf' | null {
  if (file.type.startsWith('image/') || /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(file.name)) return 'image';
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return 'pdf';
  return null;
}

function useLocalPreviewUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return url;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
