#include <NitroLayout/Layout.h>

#include <yoga/Yoga.h>
#include <yoga/node/Node.h>

#include <algorithm>
#include <cassert>
#include <cmath>

namespace yoga = facebook::yoga;

struct NLNode final {
  explicit NLNode(float pixelsPerPoint) {
    config.setPointScaleFactor(pixelsPerPoint);
    yoga.setContext(this);
  }

  yoga::Config config{yoga::Config::getDefault()};
  yoga::Node yoga{&config};
  NLMeasureCallback measure = nullptr;
  void* measureContext = nullptr;
  NLFrameCallback applyFrame = nullptr;
  void* frameContext = nullptr;
  NLInsets appliedInsets{};
  NLFrame applied{0.f, 0.f, NAN, NAN};
  // The viewport of the last solve with this node as the root.
  bool hasViewport = false;
  float viewportWidth = NAN;
  float viewportHeight = NAN;
};

namespace {

static_assert(static_cast<int>(YGMeasureModeUndefined) == NLMeasureUndefined);
static_assert(static_cast<int>(YGMeasureModeExactly) == NLMeasureExactly);
static_assert(static_cast<int>(YGMeasureModeAtMost) == NLMeasureAtMost);
static_assert(static_cast<int>(YGWrapNoWrap) == NLNoWrap);
static_assert(static_cast<int>(YGWrapWrap) == NLWrap);
static_assert(static_cast<int>(YGWrapWrapReverse) == NLWrapReverse);

constexpr YGEdge edges[] = {YGEdgeLeft, YGEdgeRight, YGEdgeTop, YGEdgeBottom};
constexpr YGFlexDirection directions[] = {
    YGFlexDirectionColumn, YGFlexDirectionRow, YGFlexDirectionRowReverse, YGFlexDirectionColumnReverse};
constexpr YGAlign alignments[] = {
    YGAlignAuto, YGAlignStretch, YGAlignFlexStart, YGAlignFlexEnd, YGAlignCenter, YGAlignBaseline};
constexpr YGJustify justifications[] = {
    YGJustifyFlexStart, YGJustifyCenter, YGJustifyFlexEnd, YGJustifySpaceBetween, YGJustifySpaceAround, YGJustifySpaceEvenly};
constexpr YGPositionType positions[] = {YGPositionTypeAbsolute, YGPositionTypeRelative, YGPositionTypeStatic};
constexpr YGOverflow overflow[] = {YGOverflowVisible, YGOverflowHidden, YGOverflowScroll};

NLNode* viewNode(const yoga::Node* node) {
  return static_cast<NLNode*>(node->getContext());
}

template <typename Setter>
Setter lengthSetter(NLLengthUnit unit, Setter points, Setter percent) {
  return unit == NLPercent ? percent : points;
}

YGSize measureView(YGNodeConstRef node, float width, YGMeasureMode widthMode, float height, YGMeasureMode heightMode) {
  auto* view = static_cast<NLNode*>(YGNodeGetContext(node));
  const auto horizontal = static_cast<NLConstraintMode>(widthMode);
  const auto vertical = static_cast<NLConstraintMode>(heightMode);
  const auto size = view->measure(view->measureContext, width, horizontal, height, vertical);
  return {size.width, size.height};
}

void apply(NLNode& node, const NLNode& root) {
  if (!node.yoga.getHasNewLayout())
    return;
  node.yoga.setHasNewLayout(false);
  if (node.applyFrame != nullptr) {
    auto frame = NLGetFrame(&node);
    if (&node == &root) {
      frame.x = 0.f;
      frame.y = 0.f;
    }
    // Yoga also sets hasNewLayout when a cached child participates in a parent solve.
    const auto& last = node.applied;
    const auto insets = NLGetInsets(&node);
    const auto& lastInsets = node.appliedInsets;
    // Percentage padding can change after a parent resize even if this frame stays the same.
    const bool insetsChanged = insets.left != lastInsets.left || insets.right != lastInsets.right ||
                               insets.top != lastInsets.top || insets.bottom != lastInsets.bottom;
    if (insetsChanged || frame.x != last.x || frame.y != last.y || frame.width != last.width || frame.height != last.height) {
      node.applied = frame;
      node.appliedInsets = insets;
      node.applyFrame(node.frameContext, frame.x, frame.y, frame.width, frame.height);
    }
  }
  for (auto* child : node.yoga.getChildren()) {
    auto* view = viewNode(child);
    apply(*view, root);
  }
}

} // namespace

NLNodeRef NLCreate(float pixelsPerPoint) {
  return new NLNode(pixelsPerPoint);
}

void NLDestroy(NLNodeRef node) {
  auto* parent = node->yoga.getOwner();
  if (parent != nullptr)
    YGNodeRemoveChild(parent, &node->yoga);
  YGNodeRemoveAllChildren(&node->yoga);
  delete node;
}

void NLSetScale(NLNodeRef node, float pixelsPerPoint) {
  if (node->config.getPointScaleFactor() == pixelsPerPoint)
    return;
  node->config.setPointScaleFactor(pixelsPerPoint);
  node->yoga.markDirtyAndPropagate();
}

void NLSetMeasureCallback(NLNodeRef node, void* context, NLMeasureCallback callback) {
  node->measureContext = context;
  node->measure = callback;
  node->yoga.setMeasureFunc(callback ? measureView : nullptr);
  node->yoga.markDirtyAndPropagate();
}

void NLSetFrameCallback(NLNodeRef node, void* context, NLFrameCallback callback) {
  if (node->frameContext == context && node->applyFrame == callback)
    return;
  node->frameContext = context;
  node->applyFrame = callback;
  node->applied.width = NAN;
  if (callback != nullptr) {
    for (auto* pending = &node->yoga; pending && !pending->getHasNewLayout(); pending = pending->getOwner())
      pending->setHasNewLayout(true);
  }
}

void NLMarkDirty(NLNodeRef node) {
  node->yoga.markDirtyAndPropagate();
}

bool NLIsDirty(NLNodeRef node) {
  return node->yoga.isDirty();
}

NLInsets NLGetInsets(NLNodeRef node) {
  const auto& layout = node->yoga.getLayout();
  const auto inset = [&layout](yoga::PhysicalEdge edge) { return layout.padding(edge) + layout.border(edge); };
  return {inset(yoga::PhysicalEdge::Top), inset(yoga::PhysicalEdge::Right),
          inset(yoga::PhysicalEdge::Bottom), inset(yoga::PhysicalEdge::Left)};
}

NLFrame NLGetFrame(NLNodeRef node) {
  const auto& layout = node->yoga.getLayout();
  return {layout.position(yoga::PhysicalEdge::Left), layout.position(yoga::PhysicalEdge::Top),
          layout.dimension(yoga::Dimension::Width), layout.dimension(yoga::Dimension::Height)};
}

NLNodeRef NLParent(NLNodeRef node) {
  auto* parent = node->yoga.getOwner();
  return parent ? viewNode(parent) : nullptr;
}

NLNodeRef NLFirstChild(NLNodeRef node) {
  const auto& children = node->yoga.getChildren();
  return children.empty() ? nullptr : viewNode(children.front());
}

NLNodeRef NLNextSibling(NLNodeRef node) {
  auto* parent = node->yoga.getOwner();
  if (parent == nullptr)
    return nullptr;
  const auto& children = parent->getChildren();
  auto current = std::find(children.begin(), children.end(), &node->yoga);
  ++current;
  return current == children.end() ? nullptr : viewNode(*current);
}

size_t NLChildCount(NLNodeRef node) {
  return node->yoga.getChildCount();
}

void NLAppendChild(NLNodeRef parent, NLNodeRef child) {
  const auto& children = parent->yoga.getChildren();
  if (!children.empty() && children.back() == &child->yoga)
    return;
  if (auto* previous = child->yoga.getOwner())
    YGNodeRemoveChild(previous, &child->yoga);
  const auto index = children.size();
  YGNodeInsertChild(&parent->yoga, &child->yoga, index);
}

void NLInsertBefore(NLNodeRef parent, NLNodeRef child, NLNodeRef before) {
  const bool validReference = before != nullptr && before->yoga.getOwner() == &parent->yoga;
#ifdef NITRO_DEBUG
  assert(validReference && "The reference node must belong to this parent");
#endif
  if (!validReference || child == before)
    return;
  if (auto* previous = child->yoga.getOwner()) {
    if (previous == &parent->yoga && NLNextSibling(child) == before)
      return;
    YGNodeRemoveChild(previous, &child->yoga);
  }
  const auto& children = parent->yoga.getChildren();
  const auto insertion = std::find(children.begin(), children.end(), &before->yoga);
  const auto index = static_cast<size_t>(insertion - children.begin());
  YGNodeInsertChild(&parent->yoga, &child->yoga, index);
}

void NLRemoveChild(NLNodeRef parent, NLNodeRef child) {
  YGNodeRemoveChild(&parent->yoga, &child->yoga);
}

void NLSolve(NLNodeRef root, float width, float height) {
  root->hasViewport = true;
  root->viewportWidth = width;
  root->viewportHeight = height;
  YGNodeCalculateLayout(&root->yoga, width, height, YGDirectionLTR);
}

void NLApplyLayout(NLNodeRef root) {
  apply(*root, *root);
}

void NLLayoutIfNeeded(NLNodeRef node) {
  auto* root = &node->yoga;
  while (auto* owner = root->getOwner())
    root = owner;
  auto* view = viewNode(root);
  if (!view->hasViewport || !root->isDirty())
    return;
  YGNodeCalculateLayout(root, view->viewportWidth, view->viewportHeight, YGDirectionLTR);
  apply(*view, *view);
}

void NLSetWidth(NLNodeRef node, float value, NLLengthUnit unit) {
  if (std::isnan(value)) {
    YGNodeStyleSetWidthAuto(&node->yoga);
    return;
  }
  const auto setter = lengthSetter(unit, YGNodeStyleSetWidth, YGNodeStyleSetWidthPercent);
  setter(&node->yoga, value);
}

void NLSetHeight(NLNodeRef node, float value, NLLengthUnit unit) {
  if (std::isnan(value)) {
    YGNodeStyleSetHeightAuto(&node->yoga);
    return;
  }
  const auto setter = lengthSetter(unit, YGNodeStyleSetHeight, YGNodeStyleSetHeightPercent);
  setter(&node->yoga, value);
}

void NLSetAspectRatio(NLNodeRef node, float ratio) {
  YGNodeStyleSetAspectRatio(&node->yoga, ratio);
}

void NLSetMinWidth(NLNodeRef node, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetMinWidth, YGNodeStyleSetMinWidthPercent);
  setter(&node->yoga, value);
}

void NLSetMaxWidth(NLNodeRef node, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetMaxWidth, YGNodeStyleSetMaxWidthPercent);
  setter(&node->yoga, value);
}

void NLSetMinHeight(NLNodeRef node, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetMinHeight, YGNodeStyleSetMinHeightPercent);
  setter(&node->yoga, value);
}

void NLSetMaxHeight(NLNodeRef node, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetMaxHeight, YGNodeStyleSetMaxHeightPercent);
  setter(&node->yoga, value);
}

void NLSetFlexGrow(NLNodeRef node, float value) {
  YGNodeStyleSetFlexGrow(&node->yoga, value);
}

void NLSetFlexShrink(NLNodeRef node, float value) {
  YGNodeStyleSetFlexShrink(&node->yoga, value);
}

void NLSetFlexBasis(NLNodeRef node, float points) {
  if (std::isnan(points))
    YGNodeStyleSetFlexBasisAuto(&node->yoga);
  else
    YGNodeStyleSetFlexBasis(&node->yoga, points);
}

void NLSetFlexDirection(NLNodeRef node, NLFlexDirection direction) {
  YGNodeStyleSetFlexDirection(&node->yoga, directions[direction]);
}

void NLSetFlexWrap(NLNodeRef node, NLFlexWrap wrap) {
  YGNodeStyleSetFlexWrap(&node->yoga, static_cast<YGWrap>(wrap));
}

void NLSetRowGap(NLNodeRef node, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetGap, YGNodeStyleSetGapPercent);
  setter(&node->yoga, YGGutterRow, value);
}

void NLSetColumnGap(NLNodeRef node, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetGap, YGNodeStyleSetGapPercent);
  setter(&node->yoga, YGGutterColumn, value);
}

void NLSetJustifyContent(NLNodeRef node, NLJustification justification) {
  YGNodeStyleSetJustifyContent(&node->yoga, justifications[justification]);
}

void NLSetAlignItems(NLNodeRef node, NLAlignment alignment) {
  YGNodeStyleSetAlignItems(&node->yoga, alignments[alignment]);
}

void NLSetAlignSelf(NLNodeRef node, NLAlignment alignment) {
  YGNodeStyleSetAlignSelf(&node->yoga, alignments[alignment]);
}

void NLSetPositionType(NLNodeRef node, NLPositionType type) {
  YGNodeStyleSetPositionType(&node->yoga, positions[type]);
}

void NLSetHidden(NLNodeRef node, bool hidden) {
  const auto display = hidden ? YGDisplayNone : YGDisplayFlex;
  YGNodeStyleSetDisplay(&node->yoga, display);
}

void NLSetOverflow(NLNodeRef node, NLOverflow value) {
  YGNodeStyleSetOverflow(&node->yoga, overflow[value]);
}

void NLSetInset(NLNodeRef node, NLEdge edge, float value, NLLengthUnit unit) {
  if (std::isnan(value)) {
    YGNodeStyleSetPositionAuto(&node->yoga, edges[edge]);
    return;
  }
  const auto setter = lengthSetter(unit, YGNodeStyleSetPosition, YGNodeStyleSetPositionPercent);
  setter(&node->yoga, edges[edge], value);
}

void NLSetMargin(NLNodeRef node, NLEdge edge, float value, NLLengthUnit unit) {
  if (std::isnan(value)) {
    YGNodeStyleSetMarginAuto(&node->yoga, edges[edge]);
    return;
  }
  const auto setter = lengthSetter(unit, YGNodeStyleSetMargin, YGNodeStyleSetMarginPercent);
  setter(&node->yoga, edges[edge], value);
}

void NLSetPadding(NLNodeRef node, NLEdge edge, float value, NLLengthUnit unit) {
  const auto setter = lengthSetter(unit, YGNodeStyleSetPadding, YGNodeStyleSetPaddingPercent);
  setter(&node->yoga, edges[edge], value);
}

void NLSetBorder(NLNodeRef node, NLEdge edge, float points) {
  YGNodeStyleSetBorder(&node->yoga, edges[edge], points);
}
