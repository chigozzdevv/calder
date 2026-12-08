"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  ariaLabel?: string;
  className?: string;
  menuClassName?: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  value: string;
  wrapperClassName?: string;
}

/** Accessible dropdown using flex spacing so text and chevron never collide. */
export function Select({
  ariaLabel,
  className = "",
  menuClassName = "",
  onChange,
  options,
  placeholder = "Select…",
  value,
  wrapperClassName = "",
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selected = options.find((opt) => opt.value === value) ?? options[0];

  return (
    <div ref={rootRef} className={`relative ${wrapperClassName || "shrink-0"}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={options.length === 0}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex w-full max-w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap py-2 pl-3 pr-2.5 text-left outline-none disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-[#9c9cb4] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && options.length > 0 && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute left-0 z-50 mt-1.5 w-max min-w-full overflow-hidden rounded-[9px] border border-[#2d2d45] bg-[#171725] py-1 shadow-[0_14px_32px_rgba(0,0,0,0.52)] ${menuClassName}`}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 whitespace-nowrap px-3 py-1.5 text-left text-[13px] transition-colors ${
                  active
                    ? "bg-[#25253c] font-medium text-[#F3F4F8]"
                    : "text-[#b8b8ce] hover:bg-[#202034] hover:text-[#F3F4F8]"
                }`}
              >
                <span>{opt.label}</span>
                {active && <Check className="h-3 w-3 shrink-0 text-[#F3F4F8]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
