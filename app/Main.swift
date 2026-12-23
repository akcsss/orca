import UIKit
import WebKit
@main final class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(_ a: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
    let c = UISceneConfiguration(name: nil, sessionRole: s.role); c.delegateClass = SceneDelegate.self; return c
  }
}
final class LogWindow: UIWindow {
  override func sendEvent(_ e: UIEvent) {
    for t in e.allTouches ?? [] where t.phase != .moved && t.phase != .stationary { dz("touch \(t.phase.rawValue) y=\(Int(t.location(in: self).y))") }
    super.sendEvent(e)
  }
}
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let ws = scene as? UIWindowScene else { return }
    window = LogWindow(windowScene: ws); window?.rootViewController = VC(); window?.makeKeyAndVisible()
  }
}
final class Host: UIView {
  let back = UIPanGestureRecognizer(); let dismiss = MobileWebShellInteractiveKeyboardDismiss(); let webView: WKWebView
  init(_ config: WKWebViewConfiguration) {
    webView = WKWebView(frame: .zero, configuration: config)
    super.init(frame: .zero)
    back.isEnabled = false; addGestureRecognizer(back)
    if ProcessInfo.processInfo.environment["CONTROL"] == nil { dismiss.install(in: self, backEdgePan: back) }
    webView.isInspectable = false
    webView.scrollView.contentInsetAdjustmentBehavior = .never; webView.scrollView.bounces = false
    webView.translatesAutoresizingMaskIntoConstraints = false; addSubview(webView)
    NSLayoutConstraint.activate([webView.topAnchor.constraint(equalTo: topAnchor), webView.bottomAnchor.constraint(equalTo: bottomAnchor), webView.leadingAnchor.constraint(equalTo: leadingAnchor), webView.trailingAnchor.constraint(equalTo: trailingAnchor)])
    webView.scrollView.panGestureRecognizer.require(toFail: back)
    dismiss.attach(webView: webView)
    hideKeyboardAccessoryBar(of: webView); ignoreKeyboardNotifications(in: webView)
  }
  required init?(coder: NSCoder) { fatalError() }
  override func didMoveToWindow() { super.didMoveToWindow(); dismiss.windowAttachmentDidChange(attached: window != nil) }
  override func layoutSubviews() { super.layoutSubviews(); dismiss.hostLayoutDidChange(bounds: bounds) }
}
final class VC: UIViewController, WKScriptMessageHandler {
  var host: Host!; var native: [[Double]] = []
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    let d = m.body as? [String: Double]; host.dismiss.setDismissZone(d?["composerHeight"] == nil ? nil : d)
  }
  func js(_ s: String) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.02) { self.host.webView.evaluateJavaScript(s, completionHandler: nil) } }
  override func viewDidLoad() {
    super.viewDidLoad(); view.backgroundColor = .white
    let config = WKWebViewConfiguration(); config.userContentController.add(self, name: "zone")
    host = Host(config); host.frame = view.bounds; host.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(host)
    host.dismiss.onDragActiveChange = { [weak self] a in self?.js("__shell.drag(\(a))") }
    for (n, k) in [(UIResponder.keyboardWillShowNotification, "keyboardWillShow"), (UIResponder.keyboardWillHideNotification, "keyboardWillHide"), (UIResponder.keyboardWillChangeFrameNotification, "keyboardWillChangeFrame")] {
      NotificationCenter.default.addObserver(forName: n, object: nil, queue: .main) { [weak self] note in
        guard let self, let f = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue else { return }
        let d = ((note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? NSNumber)?.doubleValue ?? 0) * 1000
        self.js("__shell.kb('\(k)',\(f.minY),\(f.height),\(d),\(self.view.window?.bounds.height ?? 0),\(UIScreen.main.bounds.height))")
      }
    }
    host.webView.loadFileURL(Bundle.main.url(forResource: "index", withExtension: "html")!, allowingReadAccessTo: Bundle.main.bundleURL)
    Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in self?.dump() }
  }
  func dump() {
    let out = ProcessInfo.processInfo.environment["OUT"] ?? NSTemporaryDirectory() + "x.json"
    host.webView.evaluateJavaScript("__report()") { r, e in
      let s = "{\"page\":\(r as? String ?? "null"),\"err\":\"\(e.map { "\($0)" }?.replacingOccurrences(of: "\"", with: "'").replacingOccurrences(of: "\n", with: " ") ?? "")\",\"native\":[],\"log\":\(String(data: try! JSONSerialization.data(withJSONObject: dzLog), encoding: .utf8)!),\"guide\":\(Mirror(reflecting: self.host.dismiss).children.contains { $0.label == "guide" && !"\($0.value)".hasPrefix("nil") }),\"fr\":\(self.host.webView.isFirstResponder)}"
      try? s.write(toFile: out, atomically: true, encoding: .utf8)
    }
  }
}
