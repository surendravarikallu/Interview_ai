import type { KeyboardEvent } from "react";

/**
 * Props that make a non-button container (a selectable card or folder header) operable by keyboard and
 * announced correctly. Prefer a real <button>; use this where block layout or styling rules it out.
 */
export function pressable(onPress: () => void, state: { pressed?: boolean; expanded?: boolean } = {}) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onClick: onPress,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onPress();
      }
    },
    "aria-pressed": state.pressed,
    "aria-expanded": state.expanded,
  };
}
