import { useCallback, useState } from "react";
import type { MouseEvent, ImgHTMLAttributes } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { XIcon } from "lucide-react";

/**
 * One image zoom surface for every captured image the console renders. The
 * source is already classified by `captured-image.ts`; this layer only shows
 * it larger — it never parses data URLs or guesses an extension a second time.
 */
export type ImageZoomTarget = {
  readonly src: string;
  readonly alt: string;
};

export function ImageZoomDialog({
  onOpenChange,
  target,
}: {
  onOpenChange: (open: boolean) => void;
  target: ImageZoomTarget | null;
}) {
  return (
    <DialogPrimitive.Root onOpenChange={onOpenChange} open={target !== null}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="image-zoom__overlay"
          onPointerDown={() => onOpenChange(false)}
        />
        <DialogPrimitive.Content
          aria-label={target?.alt || "放大图片"}
          className="image-zoom__content"
          // The content covers the viewport to center the image, so a click on
          // the empty area is *inside* the content, not an outside dismiss.
          // Close explicitly when the pointer lands on the content itself.
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              onOpenChange(false);
            }
          }}
        >
          <DialogPrimitive.Title className="sr-only">放大图片</DialogPrimitive.Title>
          {target ? (
            <img
              alt={target.alt}
              className="image-zoom__image"
              src={target.src}
            />
          ) : null}
          <DialogPrimitive.Close aria-label="关闭图片放大" className="image-zoom__close">
            <XIcon aria-hidden="true" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Local zoom state for a single `<img>` rendered directly by a component. */
export function ZoomableImage({
  className,
  ...props
}: ImgHTMLAttributes<HTMLImageElement>) {
  const [target, setTarget] = useState<ImageZoomTarget | null>(null);
  const alt = typeof props.alt === "string" ? props.alt : "捕获图片";
  return (
    <>
      <button
        aria-label={`放大图片：${alt}`}
        className="image-zoom__trigger"
        onClick={() => setTarget({ src: props.src ?? "", alt })}
        type="button"
      >
        <img {...props} className={className} />
      </button>
      <ImageZoomDialog onOpenChange={(open) => !open && setTarget(null)} target={target} />
    </>
  );
}

/**
 * Click delegation for Markdown-rendered images: `MarkdownView` sets the HTML
 * in one commit, so the listener belongs on its container, not on each `<img>`
 * the sanitizer produced.
 */
export function useMarkdownImageZoom() {
  const [target, setTarget] = useState<ImageZoomTarget | null>(null);
  const onClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const element = (event.target as HTMLElement).closest("img");
    if (!element) {
      return;
    }
    const src = element.currentSrc || element.src;
    if (!src) {
      return;
    }
    event.preventDefault();
    setTarget({ src, alt: element.alt || "捕获图片" });
  }, []);
  return {
    dialog: (
      <ImageZoomDialog onOpenChange={(open) => !open && setTarget(null)} target={target} />
    ),
    onClick,
  };
}
