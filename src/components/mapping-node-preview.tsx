import { ArrowRight, Boxes, Layers3 } from "lucide-react";
import { useMemo } from "react";
import { getAtomPlatformConfig } from "@/config/atom-platforms";
import { getCanonicalEventNote } from "@/config/mapping-copy";
import { cn } from "@/lib/utils";

/**
 * Read-only preview of the node an event lands on. The atom definitions come
 * from the same platform config the canvas renders; this card never edits or
 * duplicates them. Layer ids (also valid rule targets) render as a layer card.
 */
export function MappingNodePreview({
  atomId,
  eventName,
  compact = false,
  showEvent = true,
}: {
  atomId?: string;
  eventName?: string;
  compact?: boolean;
  showEvent?: boolean;
}) {
  const { atom, layer, layers } = useMemo(() => {
    const config = getAtomPlatformConfig();
    const foundAtom = config.atoms.find((item) => item.id === atomId);
    return {
      atom: foundAtom,
      layer: config.layers.find(
        (item) => item.id === (foundAtom?.layer ?? atomId),
      ),
      layers: config.layers,
    };
  }, [atomId]);

  const note = eventName ? getCanonicalEventNote(eventName) : null;
  const layerLabel = layer?.label ?? "未绑定图层";

  return (
    <div className={cn("mapping-node-preview", compact && "is-compact")}>
      {eventName && showEvent ? (
        <div className="mapping-node-preview__event">
          <span className="mapping-node-preview__eyebrow">{note?.category} · 规范事件</span>
          <strong>{eventName}</strong>
          <p>{note?.meaning}</p>
        </div>
      ) : null}

      <div className="mapping-node-preview__flow" aria-hidden="true">
        <span>触发</span>
        <ArrowRight size={12} />
        <span>节点配置</span>
      </div>

      <div className="mapping-node-preview__node">
        <div className="mapping-node-preview__node-head">
          {atom ? <Boxes size={14} aria-hidden="true" /> : <Layers3 size={14} aria-hidden="true" />}
          <strong>{atom?.label ?? layer?.label ?? atomId ?? "未选择节点"}</strong>
          <span className="mapping-node-preview__badge">
            {atom?.key ?? layer?.index ?? "—"}
          </span>
        </div>
        {atom ? (
          <>
            <p>{atom.description}</p>
            <div className="mapping-node-preview__meta">
              <span>{atom.section}</span>
              <span>{atom.kind}</span>
              <span>{layerLabel}</span>
            </div>
            <div className="mapping-node-preview__io">
              <span className="mapping-node-preview__io-label">输入</span>
              {(atom.input.length ? atom.input : ["—"]).map((item) => (
                <code key={item}>{item}</code>
              ))}
              <ArrowRight size={11} aria-hidden="true" />
              <span className="mapping-node-preview__io-label">输出</span>
              {(atom.output.length ? atom.output : ["—"]).map((item) => (
                <code key={item}>{item}</code>
              ))}
            </div>
          </>
        ) : layer ? (
          <>
            <p>{layer.description}</p>
            <div className="mapping-node-preview__meta">
              <span>{layer.index}</span>
              <span>{layers.length} 个图层之一</span>
            </div>
          </>
        ) : (
          <p>该落点暂无节点配置，规则仍按内置事件表生效。</p>
        )}
      </div>
    </div>
  );
}
