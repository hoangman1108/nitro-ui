#pragma once
#include <fbjni/fbjni.h>
#include <NitroLayout/Layout.h>

namespace margelo::nitro::renderer {
class LayoutNode final : public facebook::jni::HybridClass<LayoutNode> {
public:
  static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/renderer/LayoutNode;";
  static void registerNatives();
  ~LayoutNode();

private:
  friend HybridBase;
  struct Measure : facebook::jni::JavaClass<Measure> {
    static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/renderer/LayoutNode$Measure;";
  };
  struct ViewState : facebook::jni::JavaClass<ViewState> {
    static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/renderer/ViewState;";
  };
  LayoutNode(float scale, facebook::jni::alias_ref<Measure> measure, facebook::jni::alias_ref<ViewState> owner);
  static facebook::jni::local_ref<jhybriddata> initHybrid(facebook::jni::alias_ref<jhybridobject>, float scale,
                                                          facebook::jni::alias_ref<Measure> measure,
                                                          facebook::jni::alias_ref<ViewState> owner);
  double pointerNative();
  void markDirtyNative();
  void layoutIfNeededNative();
  void setScaleNative(float scale);
  void setLayoutConstraintsNative(float width, float height);
  void readInsetsNative(facebook::jni::alias_ref<facebook::jni::JArrayFloat> values);
  static NLSize measure(void* context, float width, NLConstraintMode widthMode, float height, NLConstraintMode heightMode);
  static void applyFrame(void* context, float x, float y, float width, float height);
  facebook::jni::weak_ref<Measure> _measure;
  facebook::jni::weak_ref<ViewState> _owner;
  NLNodeRef _node;
};
} // namespace margelo::nitro::renderer
