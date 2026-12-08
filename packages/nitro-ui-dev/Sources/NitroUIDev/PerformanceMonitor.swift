#if DEBUG
import UIKit

/// A card above the app with the main thread's frame rate and the app's memory footprint.
/// React renders on the main thread, so a slow render lowers the frame rate shown here.
@MainActor
final class PerformanceMonitor: NSObject {
  static let shared = PerformanceMonitor()
  private static let enabledKey = "NitroUIDevPerformanceMonitor"

  private var window: PassthroughWindow?
  private var card: PerformanceMonitorView?
  private var sampler: FrameSampler?
  private var minimumFPS: Double?

  var isEnabled: Bool { UserDefaults.standard.bool(forKey: Self.enabledKey) }

  override private init() {
    super.init()
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(sceneDidEnterBackground(_:)),
      name: UIScene.didEnterBackgroundNotification, object: nil
    )
    center.addObserver(
      self, selector: #selector(sceneWillEnterForeground(_:)),
      name: UIScene.willEnterForegroundNotification, object: nil
    )
  }

  func toggle() {
    let enabled = isEnabled == false
    UserDefaults.standard.set(enabled, forKey: Self.enabledKey)
    if enabled { show() } else { remove() }
  }

  /// Shows the card again after a reload or relaunch if it was on.
  func restore() {
    if isEnabled { show() }
  }

  /// Removes the card and keeps the saved choice, so `restore()` shows it again.
  func remove() {
    sampler?.stop()
    sampler = nil
    window?.isHidden = true
    window = nil
    card = nil
    minimumFPS = nil
  }

  private func show() {
    guard window == nil, let scene = DevTools.scene else { return }
    let window = PassthroughWindow(windowScene: scene)
    // Above the app and the reload animation, below the toast and the dev sheets.
    // Never key, so ⌘R still reaches the app.
    window.windowLevel = .alert - 2
    let controller = UIViewController()
    window.rootViewController = controller
    let card = PerformanceMonitorView()
    card.attach(to: controller.view)
    window.isHidden = false
    self.window = window
    self.card = card
    let sampler = FrameSampler { [weak self] sample in self?.update(sample) }
    self.sampler = sampler
    if scene.activationState != .background { sampler.start() }
  }

  private func update(_ sample: FrameSample) {
    let minimum = min(minimumFPS ?? sample.fps, sample.fps)
    minimumFPS = minimum
    card?.update(sample, minimumFPS: minimum, footprint: Self.footprint())
  }

  /// The memory Xcode's gauge and the system's memory limit count, in bytes.
  private static func footprint() -> UInt64? {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let result = withUnsafeMutablePointer(to: &info) { pointer in
      pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { raw in
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), raw, &count)
      }
    }
    return result == KERN_SUCCESS ? info.phys_footprint : nil
  }

  // Frames stop in the background, so a window open across it would count the whole absence as dropped frames.
  @objc private func sceneDidEnterBackground(_ notification: Notification) {
    guard notification.object as? UIWindowScene === DevTools.scene else { return }
    sampler?.stop()
  }

  @objc private func sceneWillEnterForeground(_ notification: Notification) {
    guard notification.object as? UIWindowScene === DevTools.scene else { return }
    sampler?.start()
  }
}

struct FrameSample {
  /// Frames the main thread presented per second.
  let fps: Double
  /// The display's current refresh rate, which ProMotion screens change while the app runs.
  let refreshRate: Double
  /// Frames the display showed again because the main thread missed their deadline.
  let dropped: Int
}

/// Counts `CADisplayLink` ticks on the main run loop each second, as React Native's performance monitor does.
@MainActor
private final class FrameSampler: NSObject {
  private static let sampleSeconds: CFTimeInterval = 1

  private let onSample: (FrameSample) -> Void
  private var link: CADisplayLink?
  private var windowStart: CFTimeInterval = 0
  private var lastTimestamp: CFTimeInterval = 0
  private var frames = 0
  private var dropped = 0

  init(onSample: @escaping (FrameSample) -> Void) {
    self.onSample = onSample
  }

  func start() {
    guard link == nil else { return }
    // The link retains its target until `stop()` invalidates it.
    let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func stop() {
    link?.invalidate()
    link = nil
    windowStart = 0
    frames = 0
    dropped = 0
  }

  @objc private func tick(_ link: CADisplayLink) {
    defer { lastTimestamp = link.timestamp }
    guard windowStart > 0 else {
      windowStart = link.timestamp
      return
    }
    frames += 1
    let frameDuration = link.targetTimestamp - link.timestamp
    if frameDuration > 0 {
      let intervals = Int(((link.timestamp - lastTimestamp) / frameDuration).rounded())
      dropped += max(0, intervals - 1)
    }
    let elapsed = link.timestamp - windowStart
    guard elapsed >= Self.sampleSeconds else { return }
    let refreshRate = frameDuration > 0 ? (1 / frameDuration).rounded() : Double(UIScreen.main.maximumFramesPerSecond)
    onSample(FrameSample(fps: Double(frames) / elapsed, refreshRate: refreshRate, dropped: dropped))
    frames = 0
    dropped = 0
    windowStart = link.timestamp
  }
}

/// The draggable card that shows the latest sample.
private final class PerformanceMonitorView: UIView {
  private static let margin: CGFloat = 12

  private let fpsLabel = UILabel()
  private let detailLabel = UILabel()
  private let memoryLabel = UILabel()
  private let graph = FrameGraphView()
  private var top: NSLayoutConstraint?
  private var trailing: NSLayoutConstraint?
  private var dragStart = CGPoint.zero

  init() {
    super.init(frame: .zero)
    backgroundColor = UIColor(white: 0, alpha: 0.75)
    layer.cornerRadius = 12
    layer.cornerCurve = .continuous
    translatesAutoresizingMaskIntoConstraints = false
    isAccessibilityElement = true
    accessibilityLabel = "Performance monitor"
    overrideUserInterfaceStyle = .dark

    fpsLabel.font = .monospacedDigitSystemFont(ofSize: 15, weight: .semibold)
    fpsLabel.text = "– FPS"
    fpsLabel.textColor = .white
    for label in [detailLabel, memoryLabel] {
      label.font = .monospacedDigitSystemFont(ofSize: 11, weight: .regular)
      label.textColor = UIColor(white: 1, alpha: 0.7)
    }
    detailLabel.text = "Measuring…"
    memoryLabel.text = "RAM –"

    let header = UIStackView(arrangedSubviews: [fpsLabel, graph])
    header.alignment = .center
    header.spacing = 8
    let content = UIStackView(arrangedSubviews: [header, detailLabel, memoryLabel])
    content.axis = .vertical
    content.spacing = 3
    content.translatesAutoresizingMaskIntoConstraints = false
    addSubview(content)
    NSLayoutConstraint.activate([
      graph.widthAnchor.constraint(equalToConstant: 56),
      graph.heightAnchor.constraint(equalToConstant: 20),
      fpsLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 64),
      content.topAnchor.constraint(equalTo: topAnchor, constant: 8),
      content.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 10),
      content.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -10),
      content.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -8),
    ])
    addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(drag(_:))))
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  func attach(to container: UIView) {
    container.addSubview(self)
    let top = topAnchor.constraint(equalTo: container.safeAreaLayoutGuide.topAnchor, constant: 8)
    let trailing = container.safeAreaLayoutGuide.trailingAnchor.constraint(
      equalTo: trailingAnchor, constant: Self.margin
    )
    NSLayoutConstraint.activate([top, trailing])
    self.top = top
    self.trailing = trailing
  }

  func update(_ sample: FrameSample, minimumFPS: Double, footprint: UInt64?) {
    let color = Self.color(fps: sample.fps, refreshRate: sample.refreshRate)
    fpsLabel.text = "\(Int(sample.fps.rounded())) FPS"
    fpsLabel.textColor = color
    detailLabel.text = "min \(Int(minimumFPS.rounded())) · \(sample.dropped) dropped · \(Int(sample.refreshRate)) Hz"
    let megabytes = footprint.map { Int((Double($0) / 1_048_576).rounded()) }
    memoryLabel.text = megabytes.map { "RAM \($0) MB" } ?? "RAM –"
    graph.append(fraction: sample.fps / sample.refreshRate, color: color)
    accessibilityValue = [fpsLabel.text, detailLabel.text, memoryLabel.text].compactMap { $0 }.joined(separator: ", ")
  }

  private static func color(fps: Double, refreshRate: Double) -> UIColor {
    let fraction = fps / refreshRate
    if fraction >= 0.9 { return .systemGreen }
    if fraction >= 0.5 { return .systemYellow }
    return .systemRed
  }

  @objc private func drag(_ gesture: UIPanGestureRecognizer) {
    guard let container = superview, let top, let trailing else { return }
    if gesture.state == .began {
      dragStart = CGPoint(x: trailing.constant, y: top.constant)
    }
    let translation = gesture.translation(in: container)
    let guide = container.safeAreaLayoutGuide.layoutFrame
    let maximumTrailing = guide.width - bounds.width - Self.margin
    let maximumTop = guide.height - bounds.height
    trailing.constant = min(max(dragStart.x - translation.x, Self.margin), max(maximumTrailing, Self.margin))
    top.constant = min(max(dragStart.y + translation.y, 0), max(maximumTop, 0))
  }
}

/// Bars for the last samples, each as tall as its share of the refresh rate.
private final class FrameGraphView: UIView {
  private static let capacity = 28

  private var bars: [(fraction: Double, color: UIColor)] = []

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = UIColor(white: 1, alpha: 0.08)
    layer.cornerRadius = 3
    isAccessibilityElement = false
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  func append(fraction: Double, color: UIColor) {
    bars.append((min(max(fraction, 0), 1), color))
    if bars.count > Self.capacity { bars.removeFirst(bars.count - Self.capacity) }
    setNeedsDisplay()
  }

  override func draw(_ rect: CGRect) {
    let width = bounds.width / CGFloat(Self.capacity)
    let offset = CGFloat(Self.capacity - bars.count)
    for (index, bar) in bars.enumerated() {
      let height = max(1, bounds.height * CGFloat(bar.fraction))
      let x = (offset + CGFloat(index)) * width
      bar.color.setFill()
      UIRectFill(CGRect(x: x, y: bounds.height - height, width: max(1, width - 1), height: height))
    }
  }
}
#endif
