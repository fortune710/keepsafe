import React, { RefObject, useRef, useState } from "react";
import { View, StyleSheet, Pressable, TouchableOpacity, Dimensions } from "react-native";
import { Image } from "expo-image";
import ViewShot, { type ViewShotRef } from "react-native-view-shot";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import Animated, { Easing, ReduceMotion, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { MediaType } from "@/types/media";
import { MediaCanvasItem, MusicTag } from "@/types/capture";
import { scale } from "react-native-size-matters";
import { TextCanvasItem } from "./canvas/text-canvas-item";
import { MusicCanvasItem } from "./canvas/music-canvas-item";
import { StickerCanvasItem } from "./canvas/sticker-canvas-item";
import { LocationCanvasItem } from "./canvas/location-canvas-item";
import { Trash2, X } from "lucide-react-native";
import { Colors } from "@/lib/constants";
import AudioPreviewPopover from "./music/audio-preview-popover";

// Matches the photo card height on the capture details screen so the
// captured photo isn't cropped shorter than the frame that wraps it.
const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const MEDIA_PREVIEW_HEIGHT = SCREEN_HEIGHT * 0.5;

interface MediaCanvasProps {
  type: MediaType,
  uri: string,
  items: Array<MediaCanvasItem>,
  removeElement: (itemId: number) => void,
  ref: RefObject<ViewShotRef | null>,
  transformsRef: RefObject<Record<string, any>>,
  facing?: 'front' | 'back'
  onImageReady?: () => void;
}

export default function MediaCanvas({ type, removeElement, uri, ref, items, transformsRef, facing, onImageReady }: MediaCanvasProps) {
  const [showMusicPopover, setShowMusicPopover] = useState(false);
  const [selectedMusic, setSelectedMusic] = useState<MusicTag | null>(null);
  const [dragging, setDragging] = useState(false);
  const canvasRef = useRef<View>(null);
  const canvasX = useSharedValue(0);
  const canvasY = useSharedValue(0);
  const canvasWidth = useSharedValue(0);
  const canvasHeight = useSharedValue(0);

  const closeMusicPopover = () => {
    setShowMusicPopover(false);
  };

  if (!uri) return null;

  const removeItemFromCanvas = (deletedItem: MediaCanvasItem) => {
    return removeElement(deletedItem.id);
  }

  const isMirrored = facing === 'front';

  return (
    <View ref={canvasRef} style={{ flex: 1 }} onLayout={() => {
      canvasRef.current?.measureInWindow((x, y, width, height) => {
        canvasX.value = x; canvasY.value = y; canvasWidth.value = width; canvasHeight.value = height;
      });
    }}>
      <ViewShot style={{ flex: 1 }} ref={ref}>
        <View style={styles.mediaPreview}>
          <Image
            source={{ uri }}
            style={[styles.mediaPreview, isMirrored && { transform: [{ scaleX: -1 }] }]}
            contentFit="cover"
            onLoad={onImageReady}
            onError={onImageReady}
          />
          {dragging && <View pointerEvents="none" style={styles.deleteTarget} accessibilityLabel="Drag here to delete">
            <Trash2 size={20} color="white" />
          </View>}
          <View style={StyleSheet.absoluteFill}>
            {items.map((item) => (
              <DraggableItem
                key={item.id}
                item={item}
                onTransformChange={(t) => {
                  transformsRef.current[item.id] = t;
                }}
                onDeleteItem={removeItemFromCanvas}
                onDraggingChange={setDragging}
                deleteBounds={{ x: canvasX, y: canvasY, width: canvasWidth, height: canvasHeight }}
                onMusicPress={(music) => {
                  setSelectedMusic(music);
                  setShowMusicPopover(true);
                }}
              />
            ))}
          </View>
        </View>
      </ViewShot>

      {selectedMusic && (
          <AudioPreviewPopover
            music={selectedMusic}
            onClose={closeMusicPopover}
            onDismiss={() => setSelectedMusic(null)}
            isVisible={showMusicPopover}
          />
      )}
    </View>
  );
}

interface DraggableItemProps {
  item: MediaCanvasItem,
  onDeleteItem: (item: MediaCanvasItem) => void,
  onTransformChange: (t: { x: number; y: number; scale: number; rotation: number }) => void;
  onMusicPress: (music: MusicTag) => void;
  onDraggingChange: (dragging: boolean) => void;
  deleteBounds: { x: { value: number }; y: { value: number }; width: { value: number }; height: { value: number } };
}

function DraggableItem({ item, onTransformChange, onDeleteItem, onMusicPress, onDraggingChange, deleteBounds }: DraggableItemProps) {
  const [showCancel, setShowCancel] = useState<boolean>(false);

  const x = useSharedValue(100);
  const y = useSharedValue(100);
  const scale = useSharedValue(1);
  const rotation = useSharedValue(0);
  const isOverDelete = useSharedValue(false);
  const deleteBorderOpacity = useSharedValue(0);

  const isInsideDeleteTarget = (absoluteX: number, absoluteY: number) => {
    'worklet';
    return Math.abs(absoluteX - (deleteBounds.x.value + deleteBounds.width.value / 2)) <= 54
      && absoluteY >= deleteBounds.y.value + deleteBounds.height.value - 58
      && absoluteY <= deleteBounds.y.value + deleteBounds.height.value - 12;
  };

  const deleteItem = () => {
    setShowCancel(false);
    onDeleteItem(item);
  }

  const drag = Gesture.Pan().onStart(() => {
    runOnJS(onDraggingChange)(true);
  }).onChange((e) => {
    x.value += e.changeX;
    y.value += e.changeY;
    const isInside = isInsideDeleteTarget(e.absoluteX, e.absoluteY);
    if (isInside !== isOverDelete.value) {
      isOverDelete.value = isInside;
      deleteBorderOpacity.value = withTiming(isInside ? 1 : 0, {
        duration: 140,
        easing: Easing.bezier(0.23, 1, 0.32, 1),
        reduceMotion: ReduceMotion.System,
      });
    }
    runOnJS(onTransformChange)({
      x: x.value, y: y.value, scale: scale.value, rotation: rotation.value
    });
  }).onEnd((e, success) => {
    if (success && isInsideDeleteTarget(e.absoluteX, e.absoluteY)) {
      runOnJS(deleteItem)();
    }
  }).onFinalize(() => {
    isOverDelete.value = false;
    deleteBorderOpacity.value = 0;
    runOnJS(onDraggingChange)(false);
  });

  const pinch = Gesture.Pinch().onChange((e) => {
    scale.value *= e.scaleChange;
    runOnJS(onTransformChange)({
      x: x.value, y: y.value, scale: scale.value, rotation: rotation.value
    });
  });

  const rotate = Gesture.Rotation().onChange((e) => {
    rotation.value += e.rotationChange;
    runOnJS(onTransformChange)({
      x: x.value, y: y.value, scale: scale.value, rotation: rotation.value
    });
  });

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: scale.value },
      { rotateZ: `${rotation.value}rad` },
    ],
  }));
  const deleteBorderStyle = useAnimatedStyle(() => ({ opacity: deleteBorderOpacity.value }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(drag, pinch, rotate)}>
      <Animated.View
        style={[{ position: "absolute" }, style]}
      >
        <Pressable
          onLongPress={() => !showCancel && setShowCancel(true)}
          onPress={() => showCancel && setShowCancel(false)}
          delayLongPress={200}
          style={styles.itemPressable}
          pointerEvents="box-none"
        >
          <View>
          {item.type === "text" && item.text && (
            <TextCanvasItem
              text={item.text}
              textStyle={item.style}
            />
          )}

          {item.type === "music" && item.music_tag && (
            <MusicCanvasItem
              music={item.music_tag}
              onPress={() => item.music_tag && onMusicPress(item.music_tag)}
            />
          )}

          {
            item.type === "sticker" && item.sticker && (
              <StickerCanvasItem uri={item.sticker} />
            )
          }

          {
            item.type === "location" && item.location && (
              <LocationCanvasItem location={item.location} />
            )
          }
          <Animated.View pointerEvents="none" style={[styles.deleteBorder, item.type === 'sticker' && styles.stickerDeleteBorder, deleteBorderStyle]} />
          </View>

          {
            showCancel && (
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={deleteItem}
              >
                <X />
              </TouchableOpacity>
            )
          }
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}


const styles = StyleSheet.create({
  deleteBorder: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 2, borderColor: '#EF4444', borderRadius: 45 },
  stickerDeleteBorder: { borderRadius: 8 },
  deleteTarget: { position: 'absolute', bottom: 12, alignSelf: 'center', paddingHorizontal: 44, height: 46, borderRadius: 23, backgroundColor: 'rgba(185, 28, 28, 0.65)', justifyContent: 'center', alignItems: 'center' },
  mediaPreview: {
    width: '100%',
    height: MEDIA_PREVIEW_HEIGHT,
    flex: 1
  },
  textContainer: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: "black",
    borderRadius: 45
  },
  textStyle: {
    fontSize: 12,
    color: "white",
    fontWeight: "500"
  },
  musicContainer: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: "black",
    borderRadius: 45,
    display: "flex",
    flexDirection: "row",
    alignItems: "center"
  },
  musicImage: {
    width: 30,
    height: 30,
    borderRadius: 8
  },
  itemPressable: {
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: scale(12)
  },
  cancelButton: {
    width: scale(28),
    height: scale(28),
    borderRadius: '50%',
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.white
  }
})
