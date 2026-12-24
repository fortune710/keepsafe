import { useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { AlignLeft, Palette, Square, Type } from "lucide-react-native";
import { verticalScale } from "react-native-size-matters";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/tabs";
import { ColorPicker, ColorPickerArea, ColorPickerHexInput, ColorPickerHue, ColorPickerPreset, ColorPickerPresets, ColorPickerSwatch } from "@/src/components/color-picker";
import FontStyleSelector from "./font-style-selector";

type InternalTab = "text" | "textColor" | "backgroundColor" | "font";
interface TextTabProps {
  textInput: string;
  onTextChange: (text: string) => void;
  selectedColor: string;
  onColorChange: (color: string) => void;
  selectedFont: string;
  onFontChange: (font: string) => void;
  selectedBackgroundColor?: string;
  onBackgroundColorChange?: (color: string) => void;
}
const POPULAR_COLORS = [
    "#FFFFFF", "#000000", "#FF0000", "#00FF00", "#0000FF",
    "#FFFF00", "#FF00FF", "#00FFFF", "#FFA500", "#800080",
    "#FFC0CB", "#A52A2A", "#808080", "#FFD700", "#4B0082",
    "#FF1493", "#00CED1", "#32CD32", "#FF4500", "#DA70D6",
];
const MAX_COLOR_HEIGHT = verticalScale(360);
const FONTS = ["Figtree-Regular", "Arial", "Helvetica", "Times New Roman", "Georgia", "Verdana", "Tahoma", "Courier New", "Comic Sans MS", "Impact", "Lucida Console", "Palatino", "Garamond", "Bookman", "New York", "Rockwell", "Symbol", "Arial Black", "Arial Narrow", "Arial Rounded MT Bold", "Arial Unicode MS", "Book Antiqua", "Calibri", "Cambria", "Candara", "Century Gothic", "Consolas", "Corbel", "Courier", "Curlz MT", "Franklin Gothic Medium", "Garamond", "Georgia", "Helvetica", "Impact", "Lucida Console", "Lucida Fax", "Lucida Sans", "Lucida Sans Unicode", "Microsoft Sans Serif", "Myriad Pro", "New York", "Palatino Linotype", "Segoe UI", "Segoe UI Symbol", "Symbol", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana", "Webdings", "Wingdings", "Wingdings 2", "Wingdings 3"];

/** Edits canvas text, foreground color, background color and font. */
export default function TextTab({ textInput, onTextChange, selectedColor, onColorChange, selectedFont, onFontChange, selectedBackgroundColor = "#000000", onBackgroundColorChange }: TextTabProps) {
  const [activeTab, setActiveTab] = useState<InternalTab>("text");
  const [textFocused, setTextFocused] = useState(false);
  const [colorHeight, setColorHeight] = useState(verticalScale(260));
  const changeTab = (value: string) => {
    if (value !== "text") {
      Keyboard.dismiss();
      setTextFocused(false);
    }
    setActiveTab(value as InternalTab);
  };
  const colorValue = activeTab === "backgroundColor" ? selectedBackgroundColor : selectedColor;
  const onColorValueChange = activeTab === "backgroundColor" ? onBackgroundColorChange : onColorChange;
  return (
    <View style={styles.container}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.colorMeasurement}>
        <View testID="color-height-measurement" onLayout={(event) => {
          const height = Math.min(MAX_COLOR_HEIGHT, event.nativeEvent.layout.height);
          if (height > 0) setColorHeight(height);
        }}>
          <ColorControls title="Background color" value={selectedBackgroundColor} />
        </View>
      </View>
      <Tabs value={activeTab} onValueChange={changeTab} variant="segment">
        <TabsList accessibilityLabel="Text options">
          <TabsTrigger value="text" icon={Type} iconOnly accessibilityLabel="Edit text">{null}</TabsTrigger>
          <TabsTrigger value="textColor" icon={Palette} iconOnly accessibilityLabel="Text color">{null}</TabsTrigger>
          <TabsTrigger value="backgroundColor" icon={Square} iconOnly accessibilityLabel="Background color">{null}</TabsTrigger>
          <TabsTrigger value="font" icon={AlignLeft} iconOnly accessibilityLabel="Font">{null}</TabsTrigger>
        </TabsList>
      </Tabs>
      <View testID="editor-tab-content" style={{ height: colorHeight, flexShrink: 1 }}>
      {activeTab === "text" ? (
        <View style={styles.textContent}>
          <TextInput autoFocus value={textInput} onChangeText={onTextChange} placeholder="Enter text..." placeholderTextColor="#94A3B8" style={[styles.textInput, { maxHeight: Math.max(100, colorHeight - verticalScale(48)) }]} accessibilityLabel="Text" onFocus={() => setTextFocused(true)} onBlur={() => setTextFocused(false)} multiline scrollEnabled />
          {textFocused ? <Pressable accessibilityRole="button" accessibilityLabel="Done editing text" onPress={Keyboard.dismiss} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable> : null}
        </View>
      ) : null}
      {activeTab === "textColor" || activeTab === "backgroundColor" ? (
        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <ColorControls key={activeTab} title={activeTab === "textColor" ? "Text color" : "Background color"} value={colorValue} onChange={onColorValueChange} />
        </ScrollView>
      ) : null}
      {activeTab === "font" ? <FontStyleSelector fonts={FONTS} initialFont={selectedFont} onSelect={onFontChange} style={{ height: colorHeight }} /> : null}
      </View>
    </View>
  );
}

function ColorControls({ title, value, onChange }: { title: string; value: string; onChange?: (color: string) => void }) {
  return (
    <View style={styles.colorContent}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <ColorPicker value={value} onValueChange={onChange} alpha={false}>
        <View style={styles.pickerContent}>
          <ColorPickerArea /><ColorPickerHue />
          <View style={styles.hexRow}><ColorPickerHexInput /><ColorPickerSwatch /></View>
          <ColorPickerPresets accessibilityLabel="Color presets">
            {POPULAR_COLORS.map((color) => <ColorPickerPreset key={color} value={color} label={color} />)}
          </ColorPickerPresets>
        </View>
      </ColorPicker>
    </View>
  );
}
const styles = StyleSheet.create({
  container: { paddingHorizontal: 16, paddingBottom: verticalScale(16), gap: 12, flexShrink: 1 },
  colorMeasurement: { position: "absolute", top: 0, left: 16, right: 16, opacity: 0 },
  textContent: { flex: 1 },
  textInput: { minHeight: 100, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: "#E2E8F0", fontSize: 16, color: "#1E293B", textAlignVertical: "top" },
  doneButton: { alignSelf: "flex-end", paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 },
  doneText: { color: "#7C3AED", fontFamily: "Figtree-SemiBold", fontSize: 14 },
  scroll: { flex: 1 },
  colorContent: { paddingHorizontal: 4, paddingBottom: 8 },
  pickerContent: { gap: 12 },
  sectionTitle: { fontSize: 14, fontFamily: "Figtree-SemiBold", color: "#1E293B", marginBottom: 10 },
  hexRow: { flexDirection: "row", alignItems: "center", gap: 8 },
});
