#include "LayoutNode.hpp"
#include <NitroUICallbacks/CallbackBatch.hpp>
#include <bit>
#include <cstdint>
#include <stdexcept>

namespace margelo::nitro::renderer {
using namespace facebook::jni;

LayoutNode::LayoutNode(float scale, alias_ref<Measure> measure, alias_ref<ViewState> owner)
    : _measure(make_weak(measure)), _owner(make_weak(owner)), _node(NLCreate(scale)) {
  NLSetFrameCallback(_node, this, applyFrame);
  if (measure != nullptr) NLSetMeasureCallback(_node, this, LayoutNode::measure);
}
LayoutNode::~LayoutNode() {
  NLDestroy(_node);
}
local_ref<LayoutNode::jhybriddata> LayoutNode::initHybrid(alias_ref<jhybridobject>, float scale, alias_ref<Measure> measure,
                                                          alias_ref<ViewState> owner) {
  return makeCxxInstance(scale, measure, owner);
}
double LayoutNode::pointerNative() {
  static_assert(sizeof(uintptr_t) == sizeof(double));
  const auto pointer = reinterpret_cast<uintptr_t>(_node);
  return std::bit_cast<double>(pointer);
}
void LayoutNode::markDirtyNative() {
  NLMarkDirty(_node);
}
void LayoutNode::layoutIfNeededNative() {
  // A size listener can schedule a React commit. Finish applying all frames before it runs.
  nitroui::runCallbackBatch(_node, [](void* node) {
    NLLayoutIfNeeded(static_cast<NLNodeRef>(node));
  });
}
void LayoutNode::setScaleNative(float scale) {
  NLSetScale(_node, scale);
}
void LayoutNode::setLayoutConstraintsNative(float width, float height) {
  NLSetWidth(_node, width, NLPoint);
  NLSetHeight(_node, height, NLPoint);
}
void LayoutNode::readInsetsNative(alias_ref<JArrayFloat> values) {
  if (values->size() != 4) throw std::invalid_argument("Expected four layout insets.");
  const auto insets = NLGetInsets(_node);
  const float edges[] = {insets.top, insets.right, insets.bottom, insets.left};
  values->setRegion(0, 4, edges);
}
NLSize LayoutNode::measure(void* context, float width, NLConstraintMode widthMode, float height, NLConstraintMode heightMode) {
  auto* self = static_cast<LayoutNode*>(context);
  auto callback = self->_measure.lockLocal();
  if (callback == nullptr) throw std::runtime_error("The text measurement owner was released.");
  static const auto method = Measure::javaClassStatic()->getMethod<jlong(jfloat, jint, jfloat, jint)>("measure");
  const auto result = method(callback, width, widthMode, height, heightMode);
  const auto packed = static_cast<uint64_t>(result);
  const auto widthBits = static_cast<uint32_t>(packed >> 32);
  const auto heightBits = static_cast<uint32_t>(packed);
  return {std::bit_cast<float>(widthBits), std::bit_cast<float>(heightBits)};
}
void LayoutNode::applyFrame(void* context, float x, float y, float width, float height) {
  auto* self = static_cast<LayoutNode*>(context);
  auto owner = self->_owner.lockLocal();
  if (owner == nullptr) throw std::runtime_error("The layout frame owner was released.");
  static const auto method = ViewState::javaClassStatic()->getMethod<void(jdouble, jdouble, jdouble, jdouble)>("applyLayoutFrame");
  method(owner, x, y, width, height);
}
void LayoutNode::registerNatives() {
  registerHybrid({makeNativeMethod("initHybrid", LayoutNode::initHybrid), makeNativeMethod("pointerNative", LayoutNode::pointerNative),
                  makeNativeMethod("markDirtyNative", LayoutNode::markDirtyNative),
                  makeNativeMethod("layoutIfNeededNative", LayoutNode::layoutIfNeededNative),
                  makeNativeMethod("setScaleNative", LayoutNode::setScaleNative),
                  makeNativeMethod("setLayoutConstraintsNative", LayoutNode::setLayoutConstraintsNative),
                  makeNativeMethod("readInsetsNative", LayoutNode::readInsetsNative)});
}
} // namespace margelo::nitro::renderer
