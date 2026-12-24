"use client";

import Image from "next/image";
import { createPortal } from "react-dom";
import {
  type FocusEvent as ReactFocusEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { CSSProperties } from "react";
import { getItemRarityPresentation } from "./item-rarity";
import { ItemArtwork } from "./item-artwork";

export type ItemTooltipData = {
  name: string;
  description?: string | null;
  category?: string | null;
  type?: string | null;
  rarity?: string | null;
  itemLevel?: number | null;
  requiredLevel?: number | null;
  baseStats?: Readonly<Record<string, number>> | null;
  affixes?: readonly {
    stat: string;
    value: number;
    modifierType?: string | null;
  }[] | null;
  quantity?: number | null;
  baseBuyPrice?: number | null;
  baseSellPrice?: number | null;
};

type TooltipPosition = {
  left: number;
  top: number;
  width: number;
  height: number;
  compact: boolean;
};

type ItemHoverCardProps = {
  item: ItemTooltipData;
  children: ReactNode;
  className?: string;
};

type TooltipStat = {
  label: string;
  value: string;
};

const FRAME_RATIO = 584 / 825;
const TOOLTIP_GUTTER = 8;
const TOOLTIP_GAP = 12;
const activeTooltipClosers = new Map<string, () => void>();

function humanizeStat(stat: string) {
  return stat.replace(/[_\s]+/g, " ").trim();
}

function getTooltipStats(item: ItemTooltipData): TooltipStat[] {
  const baseStats = Object.entries(item.baseStats ?? {}).map(([stat, value]) => ({
    label: humanizeStat(stat),
    value: String(value),
  }));
  const affixes = (item.affixes ?? []).map((affix) => ({
    label: humanizeStat(affix.stat),
    value: `${affix.value}${affix.modifierType ? ` (${affix.modifierType})` : ""}`,
  }));

  return [...baseStats, ...affixes];
}

function overlapArea(left: number, top: number, width: number, height: number, rect: DOMRect) {
  const overlapWidth = Math.max(0, Math.min(left + width, rect.right) - Math.max(left, rect.left));
  const overlapHeight = Math.max(0, Math.min(top + height, rect.bottom) - Math.max(top, rect.top));
  return overlapWidth * overlapHeight;
}

function controlWeight(element: HTMLElement) {
  if (element.matches(".button-primary, .button-secondary")) return 20;
  if (element.matches(".inventory-slot")) return 0.3;
  if (element.matches(".item-hover-card__info")) return 0.5;
  return 2;
}

function getTooltipPosition(
  anchor: DOMRect,
  width: number,
  height: number,
  compact: boolean,
): TooltipPosition {
  const rightEdge = window.innerWidth - width - TOOLTIP_GUTTER;
  const bottomEdge = window.innerHeight - height - TOOLTIP_GUTTER;
  const candidates = [
    { left: anchor.right + TOOLTIP_GAP, top: anchor.top + (anchor.height - height) / 2 },
    { left: anchor.left - width - TOOLTIP_GAP, top: anchor.top + (anchor.height - height) / 2 },
    { left: anchor.left + (anchor.width - width) / 2, top: anchor.top - height - TOOLTIP_GAP },
    { left: anchor.left + (anchor.width - width) / 2, top: anchor.bottom + TOOLTIP_GAP },
  ];
  const controls = Array.from(
    document.querySelectorAll<HTMLElement>("button, a, input, select, textarea, [role='button']"),
  ).filter((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (compact) {
    const centeredLeft = anchor.left + (anchor.width - width) / 2;
    controls
      .filter((element) => element.matches(".button-primary, .button-secondary"))
      .forEach((element) => {
        const rect = element.getBoundingClientRect();
        candidates.push(
          { left: centeredLeft, top: rect.bottom + TOOLTIP_GUTTER },
          { left: centeredLeft, top: rect.top - height - TOOLTIP_GUTTER },
        );
      });
  }

  let bestPosition: TooltipPosition | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  candidates.forEach((candidate, index) => {
    const left = Math.max(TOOLTIP_GUTTER, Math.min(rightEdge, candidate.left));
    const top = Math.max(TOOLTIP_GUTTER, Math.min(bottomEdge, candidate.top));
    const score = controls.reduce(
      (total, element) =>
        total +
        overlapArea(left, top, width, height, element.getBoundingClientRect()) *
          controlWeight(element),
      index * 0.1,
    );

    if (score < bestScore) {
      bestScore = score;
      bestPosition = { left, top, width, height, compact };
    }
  });

  return bestPosition ?? { left: TOOLTIP_GUTTER, top: TOOLTIP_GUTTER, width, height, compact };
}

export function ItemHoverCard({ item, children, className = "" }: ItemHoverCardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPinnedRef = useRef(false);
  const tooltipId = useId();
  const [portalRoot] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : document.body,
  );
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const rarity = getItemRarityPresentation(item.rarity);
  const stats = getTooltipStats(item);
  const typeLabel = [item.type, item.category]
    .map((value) => value?.trim())
    .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index)
    .join(" · ");
  const description = item.description?.trim();
  const footer = [
    item.itemLevel != null ? `Item Lv ${item.itemLevel}` : null,
    item.quantity != null && item.quantity > 1 ? `Qty ${item.quantity}` : null,
    item.baseBuyPrice != null ? `Buy ${item.baseBuyPrice}` : null,
    item.baseSellPrice != null ? `Sell ${item.baseSellPrice}` : null,
  ].filter((value): value is string => value !== null);
  const compactFooter = [
    item.requiredLevel != null ? `Req. Lv ${item.requiredLevel}` : null,
    ...footer,
  ].filter((value): value is string => value !== null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeTooltip = useCallback(() => {
    isPinnedRef.current = false;
    setIsOpen(false);
    setPosition(null);
  }, []);

  const openTooltip = useCallback(() => {
    activeTooltipClosers.forEach((close, id) => {
      if (id !== tooltipId) close();
    });
    clearCloseTimer();
    setIsOpen(true);
  }, [clearCloseTimer, tooltipId]);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      const activeElement = document.activeElement;
      if (!isPinnedRef.current && !rootRef.current?.contains(activeElement)) {
        closeTooltip();
      }
    }, 220);
  }, [clearCloseTimer, closeTooltip]);

  function handlePointerEnter(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" || event.pointerType === "pen") {
      const currentTooltip = document.querySelector<HTMLElement>(".item-tooltip");
      const rect = currentTooltip?.getBoundingClientRect();
      if (
        currentTooltip &&
        currentTooltip.id !== tooltipId &&
        rect &&
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      ) {
        return;
      }
      openTooltip();
    }
  }

  function handlePointerLeave(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" || event.pointerType === "pen") {
      scheduleClose();
    }
  }

  function handleFocus() {
    openTooltip();
  }

  function handleBlur(event: ReactFocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof Node &&
      (rootRef.current?.contains(nextTarget) || tooltipRef.current?.contains(nextTarget))
    ) {
      return;
    }
    if (!isPinnedRef.current) scheduleClose();
  }

  function togglePinnedDetails() {
    const nextPinned = !isPinnedRef.current;
    isPinnedRef.current = nextPinned;
    if (nextPinned) openTooltip();
    else closeTooltip();
  }

  useEffect(() => {
    activeTooltipClosers.set(tooltipId, closeTooltip);
    return () => {
      activeTooltipClosers.delete(tooltipId);
      clearCloseTimer();
    };
  }, [clearCloseTimer, closeTooltip, tooltipId]);

  useEffect(() => {
    if (!isOpen) return;

    function updatePosition() {
      const anchor = rootRef.current?.getBoundingClientRect();
      if (!anchor) return;

      const compact = window.innerWidth <= 600;
      const width = Math.max(1, compact
        ? Math.min(320, window.innerWidth * 0.76, window.innerWidth - TOOLTIP_GUTTER * 2)
        : Math.min(
          320,
          window.innerWidth - TOOLTIP_GUTTER * 2,
          (window.innerHeight - TOOLTIP_GUTTER * 2) * FRAME_RATIO,
        ));
      const height = compact
        ? Math.max(1, Math.min(176, window.innerHeight - TOOLTIP_GUTTER * 2))
        : width / FRAME_RATIO;
      setPosition(getTooltipPosition(anchor, width, height, compact));
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    document.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      document.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerMove(event: PointerEvent) {
      if (isPinnedRef.current || rootRef.current?.contains(document.activeElement)) return;

      const target = event.target;
      if (target instanceof Node && rootRef.current?.contains(target)) {
        clearCloseTimer();
        return;
      }

      const rect = tooltipRef.current?.getBoundingClientRect();
      if (
        rect &&
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      ) {
        clearCloseTimer();
        return;
      }

      scheduleClose();
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        isPinnedRef.current &&
        target instanceof Node &&
        !rootRef.current?.contains(target) &&
        !tooltipRef.current?.contains(target)
      ) {
        isPinnedRef.current = false;
        closeTooltip();
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        isPinnedRef.current = false;
        closeTooltip();
      }
    }

    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [clearCloseTimer, closeTooltip, isOpen, scheduleClose]);

  const tooltipStyle: CSSProperties = {
    left: position?.left ?? 0,
    top: position?.top ?? 0,
    width: position?.width ?? 320,
    height: position?.height ?? 452,
    visibility: position ? "visible" : "hidden",
    "--item-tooltip-accent": rarity.accent,
  } as CSSProperties;

  const tooltip = isOpen && portalRoot ? createPortal(
    <div
      id={tooltipId}
      ref={tooltipRef}
      role="tooltip"
      aria-label={rarity.label ? `${item.name}, ${rarity.label}` : item.name}
      className={`item-tooltip ${rarity.className}${position?.compact ? " item-tooltip--compact" : ""}`}
      data-rarity={rarity.key.toLowerCase()}
      style={tooltipStyle}
    >
      {!position?.compact && (
        <>
          <Image
            src={rarity.frameSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            width={1152}
            height={864}
            loading="eager"
            className="item-tooltip__frame"
          />
          {item.requiredLevel != null && (
            <div className="item-tooltip__required">
              <span>Req. {item.requiredLevel}</span>
            </div>
          )}
          <h2 className="item-tooltip__name">{item.name}</h2>
          {(rarity.label || typeLabel) && (
            <p className="item-tooltip__identity">
              {rarity.label && <span>{rarity.label}</span>}
              {typeLabel && <span> · {typeLabel}</span>}
            </p>
          )}
          <div className="item-tooltip__artwork-window">
            <ItemArtwork
              size={Math.max(48, Math.round((position?.width ?? 320) * 0.29))}
              loading="eager"
            />
          </div>
          {stats.slice(0, 3).map((stat, index) => (
            <div className={`item-tooltip__stat item-tooltip__stat--${index + 1}`} key={`${stat.label}-${index}`}>
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          ))}
          <div className="item-tooltip__details">
            {description && <p className="item-tooltip__description">{description}</p>}
            {stats.slice(3).map((stat, index) => (
              <p className="item-tooltip__extra-stat" key={`${stat.label}-${index + 3}`}>
                <span aria-hidden="true">·</span> {stat.label}: {stat.value}
              </p>
            ))}
          </div>
          {footer.length > 0 && (
            <div className="item-tooltip__footer">
              {footer.map((value) => <span key={value}>{value}</span>)}
            </div>
          )}
        </>
      )}
      {position?.compact && (
        <div className="item-tooltip__compact-content">
          <header className="item-tooltip__compact-heading">
            <h2>{item.name}</h2>
            {rarity.label && <span>{rarity.label}</span>}
          </header>
          {typeLabel && <p className="item-tooltip__compact-type">{typeLabel}</p>}
          <div className="item-tooltip__compact-main">
            <ItemArtwork size={48} loading="eager" />
            <div className="item-tooltip__compact-stats">
              {stats.map((stat, index) => (
                <span key={`${stat.label}-${index}`}><strong>{stat.label}</strong> {stat.value}</span>
              ))}
            </div>
          </div>
          {description && <p className="item-tooltip__compact-description">{description}</p>}
          {compactFooter.length > 0 && (
            <p className="item-tooltip__compact-footer">{compactFooter.join(" · ")}</p>
          )}
        </div>
      )}
    </div>,
    portalRoot,
  ) : null;

  return (
    <div
      ref={rootRef}
      className={`item-hover-card ${className}`.trim()}
      role="group"
      aria-label={`${item.name} item`}
      aria-describedby={isOpen ? tooltipId : undefined}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocusCapture={handleFocus}
      onBlurCapture={handleBlur}
    >
      {children}
      <button
        type="button"
        className="item-hover-card__info"
        aria-label={`Show details for ${item.name}`}
        aria-expanded={isOpen}
        aria-describedby={isOpen ? tooltipId : undefined}
        aria-controls={isOpen ? tooltipId : undefined}
        onClick={togglePinnedDetails}
      >
        i
      </button>
      {tooltip}
    </div>
  );
}
