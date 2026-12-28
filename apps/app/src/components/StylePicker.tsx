import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { DEFAULT_TEMPLATE, POSTER_SIZES, resizeTemplate, TEMPLATE_PRESETS, type RenderTemplate, type TemplateShape } from "@pw/shared";
import { colors, fontFamily, lh, radius } from "../theme";

export interface PosterStyle {
  id: string;
  label: string;
  template: TemplateShape;
}

/** HQ's own design comes first, then the ready-made ones. */
export function posterStyles(hqTemplate: RenderTemplate | null, isTelugu: boolean): PosterStyle[] {
  const ready = TEMPLATE_PRESETS.map((preset) => ({
    id: preset.id,
    label: isTelugu ? preset.nameTe : preset.name,
    template: preset,
  }));
  return hqTemplate ? [{ id: hqTemplate.id, label: hqTemplate.name, template: hqTemplate }, ...ready] : ready;
}

/** The worker's chosen design and size. Without a choice: HQ's design as it is, or the standard one. */
export function chosenTemplate(hqTemplate: RenderTemplate | null, styleId?: string, sizeId?: string): TemplateShape {
  const design = posterStyles(hqTemplate, false).find((s) => s.id === styleId)?.template ?? hqTemplate ?? DEFAULT_TEMPLATE;
  const size = POSTER_SIZES.find((s) => s.id === sizeId);
  return size ? resizeTemplate(design, size) : design;
}

export function sizeOptions(isTelugu: boolean): PickerOption[] {
  return POSTER_SIZES.map((size) => ({ id: size.id, label: isTelugu ? size.nameTe : size.name }));
}

interface PickerOption {
  id: string;
  label: string;
}

export function StylePicker({ label, styles, selectedId, onSelect, disabled }: {
  label: string;
  styles: readonly PickerOption[];
  selectedId?: string;
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={label} style={st.scroll} contentContainerStyle={st.row}>
      {styles.map((style) => {
        const isSelected = style.id === selectedId;
        return (
          <Pressable
            key={style.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected, disabled }}
            aria-checked={isSelected}
            disabled={disabled}
            onPress={() => onSelect(style.id)}
            style={[st.chip, isSelected && st.chipOn, disabled && { opacity: 0.5 }]}
          >
            <Text style={[st.label, isSelected && st.labelOn]} numberOfLines={1}>{style.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  scroll: { flexGrow: 0, width: "100%", marginTop: 12 },
  row: { gap: 8, paddingHorizontal: 2 },
  chip: {
    minHeight: 44,
    maxWidth: 200,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#fff",
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  label: { color: colors.text, fontSize: 14, fontWeight: "700", lineHeight: lh(14), fontFamily },
  labelOn: { color: "#fff" },
});
