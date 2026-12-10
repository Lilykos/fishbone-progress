// Settings controls and small primitives (#301 split of ui.tsx): the icon,
// SettingsCard/SettingsRow, the Switch and RadioCards composite controls,
// and the one bordered-button primitive behind SettingsAction and the
// host's pill/action buttons.
//
// Focus-ring decision (#301): Pressable-based controls (BorderedButton,
// SettingsAction) honour the global `:focus-visible` rule in styles.ts.
// Switch and RadioCards are composite divs whose focus moves
// programmatically (roving tabindex, arrow keys, Home/End), where the
// browser's :focus-visible heuristic may not match, so they share the one
// focusRingStyle() implementation below, keyed off React focus state. Same
// 2px/2px geometry, accent ink. See styles.ts for the full decision.
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import { orcaTheme } from "./client.tsx";
import { ICONS } from "./icons.ts";
import { useReducedMotion } from "./reduced-motion.ts";

const colors = orcaTheme.colors;

export type IconProps = { name?: string; icon?: unknown; size?: number; color?: string; strokeWidth?: number };

export function Icon({ name, size = 16, color = colors.foreground, strokeWidth }: IconProps) {
  const Glyph = name ? ICONS[name as keyof typeof ICONS] : undefined;
  if (!Glyph) return null;
  return <Glyph size={size} color={color} strokeWidth={strokeWidth} aria-hidden />;
}

/** The shared custom outline for the composite div controls (see header). */
function focusRingStyle(focused: boolean): CSSProperties {
  return { outline: focused ? `2px solid ${colors.accent}` : "none", outlineOffset: 2 };
}

export interface SettingsRowProps {
  label: string;
  hint?: string;
  error?: string | null;
  children?: ReactNode;
  testID?: string;
  // Compact Settings: a card's rows are separated by a hairline above each row but the
  // first, so a card's last row never doubles its own border.
  first?: boolean;
}

export function SettingsCard({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface1, overflow: "hidden" }}>
      {children}
    </View>
  );
}

// Compact Settings: a labelled row: what it is and one short line about it on the left, the
// control beside it on the right. The padding is the reference plugin's, so a
// card of rows stays short.
export function SettingsRow({ label, hint, error, children, first = false }: SettingsRowProps) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderTopWidth: first ? 0 : 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text style={{ color: colors.foreground, fontSize: 13 }}>{label}</Text>
        {hint ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{hint}</Text> : null}
        {error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export interface SwitchProps {
  checked: boolean;
  onCheckedChange(checked: boolean): void;
  label: string;
  disabled?: boolean;
}

// Orca (#83): a sliding on/off switch, for a boolean host setting.
export function Switch({ checked, onCheckedChange, label, disabled = false }: SwitchProps) {
  const reduced = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const toggle = () => {
    if (!disabled) onCheckedChange(!checked);
  };
  return (
    <div
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      data-orca-switch=""
      onClick={toggle}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Spacebar" && event.key !== "Enter") return;
        event.preventDefault();
        toggle();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        width: 34,
        height: 20,
        padding: 3,
        boxSizing: "border-box",
        borderRadius: 999,
        cursor: disabled ? "default" : "pointer",
        backgroundColor: checked ? colors.accent : colors.surface2,
        opacity: disabled ? 0.6 : 1,
        ...focusRingStyle(focused),
        transition: reduced ? "none" : "background-color 150ms ease",
      }}
    >
      <span
        aria-hidden
        data-orca-switch-knob=""
        style={{
          display: "block",
          width: 14,
          height: 14,
          borderRadius: 999,
          backgroundColor: checked ? colors.accentForeground : colors.foregroundMuted,
          transform: `translateX(${checked ? 14 : 0}px)`,
          transition: reduced ? "none" : "transform 150ms ease",
        }}
      />
    </div>
  );
}

// Orca (#83): radio cards for a small set of choices, each with a one-line
// explanation. Standard radio-group semantics: one tab stop, arrow keys move
// the selection and the focus, Space/Enter pick the focused card.
export interface RadioCardOption<Value extends string> {
  value: Value;
  label: string;
  description?: string;
  // #103: a small live mark beside the label (the working indicator's preview).
  // It is drawn aria-hidden, so the card's accessible name stays its label.
  preview?: React.ReactNode;
}

// Compact Settings: how a radio group is drawn. "cards" is one tall card per option, with its
// description under the label; "rows" puts each label and its one-line hint on a row of a settings
// card, with the control at the end. The group semantics — one radiogroup, one
// tab stop, arrow keys, Space/Enter — are the same in both.
export type RadioCardsVariant = "cards" | "rows";

export interface RadioCardsProps<Value extends string> {
  value: Value;
  label: string;
  options: readonly RadioCardOption<Value>[];
  onValueChange(value: Value): void;
  disabled?: boolean;
  variant?: RadioCardsVariant;
}

export function RadioCards<Value extends string>({ value, label, options, onValueChange, disabled = false, variant = "cards" }: RadioCardsProps<Value>) {
  const [focused, setFocused] = useState<number | null>(null);
  const cards = useRef<Array<HTMLDivElement | null>>([]);
  const descriptionPrefix = useId();
  const checkedIndex = options.findIndex((option) => option.value === value);
  // An unknown stored value (settings report invalid upstream) keeps the first
  // card as the group's single tab stop, without claiming it is checked.
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;
  const pick = (index: number) => {
    const option = options[index];
    if (!disabled && option) onValueChange(option.value);
  };
  const move = (index: number, step: number) => {
    const target = (index + step + options.length) % options.length;
    pick(target);
    cards.current[target]?.focus();
  };
  const onKeyDown = (index: number, event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      move(index, 1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      move(index, -1);
    } else if (event.key === "Home") {
      event.preventDefault();
      pick(0);
      cards.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      pick(options.length - 1);
      cards.current[options.length - 1]?.focus();
    } else if (event.key === " " || event.key === "Spacebar" || event.key === "Enter") {
      event.preventDefault();
      pick(index);
    }
  };
  const dot = (selected: boolean) => (
    <span
      aria-hidden
      data-orca-radio-dot=""
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 14,
        height: 14,
        boxSizing: "border-box",
        borderRadius: 999,
        border: `1px solid ${selected ? colors.accent : colors.border}`,
        flexShrink: 0,
      }}
    >
      {selected ? <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: colors.accent }} /> : null}
    </span>
  );
  const preview = (option: RadioCardOption<Value>) =>
    option.preview ? (
      <span aria-hidden style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, flexShrink: 0 }}>
        {option.preview}
      </span>
    ) : null;
  const groupStyle: React.CSSProperties = variant === "rows" ? { display: "flex", flexDirection: "column" } : { display: "grid", gap: 8 };
  return (
    <div role="radiogroup" aria-label={label} data-orca-radio-variant={variant} style={groupStyle}>
      {options.map((option, index) => {
        const selected = index === checkedIndex;
        const isTabStop = index === tabStop;
        const descriptionId = option.description ? `${descriptionPrefix}-${index}` : undefined;
        // What every variant has in common: it is one radio, one tab stop, and it
        // answers the pointer and the arrow keys through the group's handlers.
        const common = {
          ref: (element: HTMLDivElement | null) => {
            cards.current[index] = element;
          },
          role: "radio" as const,
          "aria-checked": selected,
          "aria-label": option.label,
          "aria-describedby": descriptionId,
          "aria-disabled": disabled || undefined,
          tabIndex: disabled ? -1 : isTabStop ? 0 : -1,
          onClick: () => pick(index),
          onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => onKeyDown(index, event),
          onFocus: () => setFocused(index),
          onBlur: () => setFocused(null),
        };
        const focus = focusRingStyle(focused === index);
        const cursor = disabled ? "default" : "pointer";
        const opacity = disabled ? 0.6 : 1;

        if (variant === "rows") {
          return (
            <div
              {...common}
              key={option.value}
              data-orca-radio-row=""
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "9px 12px",
                // The card's first row never doubles its own border.
                borderTop: index === 0 ? undefined : `1px solid ${colors.border}`,
                cursor,
                opacity,
                ...focus,
              }}
            >
              <span style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
                <span style={{ color: colors.foreground, fontSize: 13, fontWeight: selected ? 600 : 400 }}>{option.label}</span>
                {option.description ? (
                  <span id={descriptionId} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: "17px" }}>
                    {option.description}
                  </span>
                ) : null}
              </span>
              {dot(selected)}
            </div>
          );
        }

        return (
          <div
            {...common}
            key={option.value}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "10px 12px",
              border: `1px solid ${selected ? colors.accent : colors.border}`,
              borderRadius: 8,
              backgroundColor: selected ? colors.surface2 : colors.surface0,
              cursor,
              opacity,
              ...focus,
            }}
          >
            <span style={{ display: "flex", marginTop: 2 }}>{dot(selected)}</span>
            <span style={{ display: "grid", gap: 2 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {preview(option)}
                <span style={{ color: colors.foreground, fontSize: 13, fontWeight: selected ? 600 : 400 }}>{option.label}</span>
              </span>
              {option.description ? (
                <span id={descriptionId} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: "17px" }}>
                  {option.description}
                </span>
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// The one bordered-button style and primitive (#301): SettingsAction and
// the host's page-notice actions, composer pills and copy-path button all
// drew this same 1px-bordered, 12px/500 small button inline. Resting and
// pressed surfaces stay per call site (the values each site drew before);
// the border, padding, radius shape, pressed/disabled opacity and label
// ink are single-homed here. A `pressedBackgroundColor`, when given, is
// what a press (or disabled) swaps to at full opacity — SettingsAction's
// old behaviour; without one a press dims to 0.8, the host buttons' old
// behaviour. Focus is the global :focus-visible rule (styles.ts).
export interface BorderedButtonStyleOptions {
  pressed: boolean;
  disabled?: boolean;
  pill?: boolean;
  backgroundColor?: string;
  pressedBackgroundColor?: string;
  paddingHorizontal?: number;
}

export function borderedButtonStyle({
  pressed,
  disabled = false,
  pill = false,
  backgroundColor,
  pressedBackgroundColor,
  paddingHorizontal = 10,
}: BorderedButtonStyleOptions): ViewStyle {
  const resting = backgroundColor ?? (pill ? colors.surface1 : colors.surface0);
  return {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal,
    paddingVertical: 4,
    borderRadius: pill ? 999 : 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: (pressed || disabled) && pressedBackgroundColor ? pressedBackgroundColor : resting,
    opacity: disabled ? 0.6 : pressed && !pressedBackgroundColor ? 0.8 : 1,
  };
}

export interface BorderedButtonProps extends Omit<BorderedButtonStyleOptions, "pressed"> {
  label: string;
  onPress(): void;
  accessibilityLabel?: string;
  icon?: ReactNode;
  testID?: string;
}

export function BorderedButton({ label, onPress, disabled = false, accessibilityLabel, icon, testID, ...styleOptions }: BorderedButtonProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }: { pressed: boolean }) => borderedButtonStyle({ pressed, disabled, ...styleOptions })}
    >
      {icon}
      <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}

export function SettingsAction({ actionLabel, onPress, disabled, ...row }: SettingsRowProps & { actionLabel: string; onPress(): void; disabled?: boolean }) {
  return (
    <SettingsRow {...row}>
      <BorderedButton
        label={actionLabel}
        onPress={onPress}
        disabled={disabled}
        paddingHorizontal={9}
        backgroundColor={colors.surface0}
        pressedBackgroundColor={colors.surface2}
      />
    </SettingsRow>
  );
}
